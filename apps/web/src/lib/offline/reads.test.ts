import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDB } from "idb";
import { session } from "@/lib/auth";
import { DB_NAME } from "./db";
import { addToOutbox, listOutbox } from "./outbox";
import { clearReads, getRead, readThrough, saveRead } from "./reads";

const signIn = (id: string, schoolId = "sch1") =>
  session.save("token", { id, phone: null, email: null, schoolId, identityType: "STAFF" });

beforeEach(async () => {
  await deleteDB(DB_NAME);
  signIn("u1");
});
afterEach(() => vi.useRealTimers());

const noSignal = () => Promise.reject(new TypeError("Failed to fetch"));
const refuse = (status: number) => () => Promise.reject(Object.assign(new Error("no"), { status }));

describe("readThrough", () => {
  it("returns fresh data and saves it for when there is no signal", async () => {
    expect(await readThrough("classes", async () => ["JSS1A"])).toEqual({ data: ["JSS1A"], saved: false });
    expect(await readThrough("classes", noSignal)).toEqual({ data: ["JSS1A"], saved: true });
  });

  it("uses the saved copy when the server is down, but never hides a refusal", async () => {
    await saveRead("classes", ["JSS1A"]);
    expect((await readThrough("classes", refuse(503))).saved).toBe(true);
    await expect(readThrough("classes", refuse(403))).rejects.toMatchObject({ status: 403 });
  });

  it("fails when nothing is saved", async () => {
    await expect(readThrough("classes", noSignal)).rejects.toThrow("Failed to fetch");
  });

  it("stops waiting for a slow network, and still saves what arrives later", async () => {
    await saveRead("classes", ["old"]);
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    let arrive = (_: string[]) => {};
    const read = readThrough("classes", () => new Promise<string[]>((r) => { arrive = r; }));
    await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
    await vi.advanceTimersByTimeAsync(6000);
    expect(await read).toEqual({ data: ["old"], saved: true });
    vi.useRealTimers();
    arrive(["new"]);
    await vi.waitFor(async () => expect(await getRead("classes")).toEqual(["new"]));
  });
});

describe("saved copies", () => {
  it("are hidden from another teacher, another school and signed-out users", async () => {
    await saveRead("classes", ["JSS1A"]);
    for (const become of [() => signIn("u2"), () => signIn("u1", "sch2"), () => session.clear()]) {
      become();
      expect(await getRead("classes")).toBeUndefined();
    }
  });

  it("are not saved under the next teacher when a download outlives its session", async () => {
    await readThrough("classes", async () => {
      signIn("u2");
      return ["JSS1A"];
    });
    expect(await getRead("classes")).toBeUndefined();
  });

  it("are wiped without losing unsent changes", async () => {
    await saveRead("classes", ["JSS1A"]);
    await addToOutbox({ kind: "attendance", group: "c1|2026-06-14", item: "s1", value: "LATE" });
    await clearReads();
    expect(await getRead("classes")).toBeUndefined();
    expect(await listOutbox()).toHaveLength(1);
  });
});
