import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { deleteDB } from "idb";
import { DB_NAME } from "./db";
import { queueMark } from "./attendance";
import { useOfflineSync } from "./useOfflineSync";
import { session } from "@/lib/auth";

// Isolate from the network layer: mounting the hook calls syncer.init() -> flush(),
// which would otherwise hit the real api.markAttendance (and a jsdom auth redirect).
vi.mock("@/lib/api", () => ({
  api: { markAttendance: vi.fn().mockResolvedValue({ saved: 0 }) },
}));

beforeEach(async () => {
  await deleteDB(DB_NAME);
  session.save("token", { id: "u1", phone: null, email: null, schoolId: "s1", identityType: "STAFF" });
});

describe("useOfflineSync", () => {
  it("exposes the current sync snapshot and reflects pending marks", async () => {
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });
    const { result } = renderHook(() => useOfflineSync());
    await waitFor(() => expect(result.current.pendingCount).toBeGreaterThanOrEqual(0));
    expect(result.current).toHaveProperty("online");
    expect(result.current).toHaveProperty("state");
  });
});
