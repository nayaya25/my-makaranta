import { beforeEach, describe, expect, it } from "vitest";
import { deleteDB } from "idb";
import { session } from "@/lib/auth";
import { DB_NAME } from "./db";
import { addToOutbox, countOthers, discard, listOutbox, markConflicts, removeSent, resolveConflict } from "./outbox";

const signIn = (id: string, schoolId = "sch1") =>
  session.save("token", { id, phone: null, email: null, schoolId, identityType: "STAFF" });

beforeEach(async () => {
  await deleteDB(DB_NAME);
  signIn("u1");
});

const score = { kind: "scores" as const, group: "c1|maths|t1", item: "s1|ca1", value: 15 as number | null, base: 10 as number | null };

describe("outbox", () => {
  it("keeps the latest change to an item, and the server value from before the first one", async () => {
    await addToOutbox(score);
    await addToOutbox({ ...score, value: 18, base: 15 });
    expect(await listOutbox()).toMatchObject([{ value: 18, base: 10 }]);
  });

  it("keeps separate items apart and filters by kind and group", async () => {
    await addToOutbox(score);
    await addToOutbox({ ...score, item: "s2|ca1" });
    await addToOutbox({ ...score, group: "c2|maths|t1" });
    await addToOutbox({ kind: "attendance", group: "c1|2026-06-14", item: "s1", value: "LATE" });
    expect(await listOutbox()).toHaveLength(4);
    expect(await listOutbox("scores")).toHaveLength(3);
    expect(await listOutbox("scores", score.group)).toHaveLength(2);
  });

  it("removes what was sent, but keeps a change made while it was being sent", async () => {
    const sent = await addToOutbox(score);
    await addToOutbox({ ...score, value: 18 });
    await removeSent([sent]);
    expect(await listOutbox()).toMatchObject([{ value: 18, base: 15 }]);
    await removeSent(await listOutbox());
    expect(await listOutbox()).toEqual([]);
  });

  it("keeps teachers and schools apart on a shared phone", async () => {
    await addToOutbox(score);
    for (const become of [() => signIn("u2"), () => signIn("u1", "sch2")]) {
      become();
      expect(await listOutbox()).toEqual([]);
      expect(await countOthers()).toBe(1);
    }
    session.clear();
    await expect(addToOutbox(score)).rejects.toThrow("signed out");
  });
});

describe("conflicts", () => {
  const conflicted = async () => {
    const entry = await addToOutbox(score);
    await markConflicts([{ entry, current: null }]);
    return (await listOutbox())[0]!;
  };

  it("keeping mine sends it against the value the school has now", async () => {
    await resolveConflict(await conflicted(), "mine");
    const [entry] = await listOutbox();
    expect(entry).toMatchObject({ value: 15, base: null });
    expect(entry?.conflict).toBeUndefined();
  });

  it("keeping theirs drops my change", async () => {
    await resolveConflict(await conflicted(), "theirs");
    expect(await listOutbox()).toEqual([]);
  });

  it("stay unsettled when the score is typed again", async () => {
    await conflicted();
    await addToOutbox({ ...score, value: 16 });
    expect(await listOutbox()).toMatchObject([{ value: 16, conflict: { current: null } }]);
  });

  it("can be discarded", async () => {
    await discard([await conflicted()]);
    expect(await listOutbox()).toEqual([]);
  });
});
