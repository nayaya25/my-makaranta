import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { deleteDB } from "idb";
import { session } from "@/lib/auth";
import { DB_NAME } from "@/lib/offline/db";
import { listOutbox } from "@/lib/offline/outbox";
import GradebookPage from "./page";

const api = vi.hoisted(() => ({
  listClasses: vi.fn(),
  listAcademicYears: vi.fn(),
  listClassLevels: vi.fn(),
  listSubjectAssignments: vi.fn(),
  getScores: vi.fn(),
  saveScores: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api, ApiError: class extends Error {} }));

const cell = (name = "Amina Bello CA1") => screen.findByLabelText(name) as Promise<HTMLInputElement>;
async function type(text: string) {
  const input = await cell();
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
}
function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}
const open = () => render(<GradebookPage />);
let teacher = 0;

beforeEach(async () => {
  cleanup();
  await deleteDB(DB_NAME);
  // A new teacher each time, so the syncer forgets the last test.
  session.save("token", { id: `u${teacher++}`, phone: null, email: null, schoolId: "s1", identityType: "STAFF" });
  setOnline(true);
  api.listClasses.mockResolvedValue([{ id: "c1", name: "JSS1A", classLevelId: "l1" }, { id: "c2", name: "JSS2A", classLevelId: "l1" }]);
  api.listAcademicYears.mockResolvedValue([{ id: "y1", name: "2026/27", terms: [{ id: "t1", number: 1, isCurrent: true }] }]);
  api.listClassLevels.mockResolvedValue([{ id: "l1" }]);
  api.listSubjectAssignments.mockResolvedValue([{ classId: "c1", subjectId: "maths", subject: { id: "maths", name: "Maths" } }]);
  api.getScores.mockResolvedValue({
    assessmentTypes: [{ id: "ca1", name: "CA1", maxScore: 20 }],
    gradeBoundaries: [],
    students: [{ studentId: "s1", firstName: "Amina", lastName: "Bello", scores: { ca1: 12 } }],
  });
  api.saveScores.mockReset().mockResolvedValue({ saved: 1, conflicts: [] });
});

describe("gradebook", () => {
  it("sends a score when the teacher leaves the box", async () => {
    open();
    await type("15");
    await waitFor(() => expect(api.saveScores).toHaveBeenCalledTimes(1));
    expect(api.saveScores.mock.calls[0]![0].scores).toEqual([{ studentId: "s1", assessmentTypeId: "ca1", value: 15, base: 12 }]);
    await screen.findByText("All scores sent");
    expect((await cell()).value).toBe("15");
  });

  it("keeps scores on the device with no signal", async () => {
    setOnline(false);
    open();
    await type("15");
    await screen.findByText("1 saved on this device");
    expect(api.saveScores).not.toHaveBeenCalled();
  });

  it("shows other people's changes after reconnecting", async () => {
    open();
    await cell();
    cleanup();
    setOnline(false);
    const fresh = await api.getScores();
    api.getScores.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    open();
    await screen.findByText(/Using the scores saved on this device/);
    api.getScores.mockResolvedValue({ ...fresh, students: [{ ...fresh.students[0], scores: { ca1: 17 } }] });
    setOnline(true);
    window.dispatchEvent(new Event("online"));
    await waitFor(async () => expect((await cell()).value).toBe("17"));
    await waitFor(() => expect(screen.queryByText(/Using the scores saved/)).toBeNull());
  });

  it.each(["21", "1.5", "abc", "-1"])("does not save %s", async (text) => {
    open();
    await type(text);
    expect((await cell()).getAttribute("aria-invalid")).toBe("true");
    expect(await listOutbox()).toEqual([]);
  });

  it("lets the teacher keep the school's score when someone else changed it", async () => {
    api.saveScores.mockResolvedValueOnce({ saved: 0, conflicts: [{ studentId: "s1", assessmentTypeId: "ca1", current: 9 }] });
    open();
    await type("15");
    await screen.findByText(/you entered 15, school has 9/);
    fireEvent.click(screen.getByText("Keep school's"));
    await waitFor(async () => expect((await cell()).value).toBe("9"));
    expect(screen.queryByText(/you entered/)).toBeNull();
    expect(api.saveScores).toHaveBeenCalledTimes(1);
  });

  it("says why the school refused scores and can discard them", async () => {
    api.saveScores.mockRejectedValueOnce(Object.assign(new Error("Results are already released."), { status: 409 }));
    open();
    await type("15");
    await screen.findByText(/Results are already released/);
    fireEvent.click(screen.getByText("Discard my unsent scores"));
    await waitFor(async () => expect((await cell()).value).toBe("12"));
    expect(await listOutbox()).toEqual([]);
  });

  it("says when a class has no subjects", async () => {
    open();
    await cell();
    fireEvent.change(screen.getByLabelText("Class"), { target: { value: "c2" } });
    await screen.findByText("No subjects");
  });
});
