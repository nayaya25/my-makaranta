import { openOfflineDb, OUTBOX } from "./db";
import { session } from "@/lib/auth";

export type Kind = "attendance" | "scores";

/** One unsent change. Phones are shared, so each belongs to the teacher who made it. */
export interface OutboxEntry<V = unknown> {
  owner: string;
  kind: Kind;
  /** Entries in the same group are sent together, e.g. one class on one day. */
  group: string;
  /** What changed within the group. A later change to the same item replaces the earlier one. */
  item: string;
  value: V;
  /** The server's value when the teacher made the change, for kinds that must not overwrite blindly. */
  base?: V;
  /** Set when the server's value is neither `base` nor `value`. Held until the teacher chooses. */
  conflict?: { current: V };
  id: string;
  queuedAt: number;
}

type NewEntry<V> = Pick<OutboxEntry<V>, "kind" | "group" | "item" | "value" | "base">;

const keyOf = (e: Pick<OutboxEntry, "owner" | "kind" | "group" | "item">) =>
  `${e.owner}|${e.kind}|${e.group}|${e.item}`;

async function withEntries(
  entries: OutboxEntry[],
  change: (saved: OutboxEntry, entry: OutboxEntry) => OutboxEntry | null,
): Promise<void> {
  if (entries.length === 0) return;
  const db = await openOfflineDb();
  const tx = db.transaction(OUTBOX, "readwrite");
  for (const entry of entries) {
    const saved = (await tx.store.get(keyOf(entry))) as OutboxEntry | undefined;
    if (!saved) continue;
    const next = change(saved, entry);
    if (next) await tx.store.put(next, keyOf(entry));
    else await tx.store.delete(keyOf(entry));
  }
  await tx.done;
  db.close();
}

export async function addToOutbox<V>(change: NewEntry<V>): Promise<OutboxEntry<V>> {
  const owner = session.owner();
  if (!owner) throw new Error("Cannot save a change while signed out");
  const db = await openOfflineDb();
  const tx = db.transaction(OUTBOX, "readwrite");
  const key = keyOf({ ...change, owner });
  const unsent = (await tx.store.get(key)) as OutboxEntry<V> | undefined;
  const entry: OutboxEntry<V> = {
    ...change,
    owner,
    base: unsent ? unsent.base : change.base,
    conflict: unsent?.conflict,
    id: crypto.randomUUID(),
    queuedAt: Date.now(),
  };
  await tx.store.put(entry, key);
  await tx.done;
  db.close();
  return entry;
}

async function all(): Promise<OutboxEntry[]> {
  const db = await openOfflineDb();
  const entries = (await db.getAll(OUTBOX)) as OutboxEntry[];
  db.close();
  return entries;
}

/** The signed-in teacher's unsent changes. */
export async function listOutbox<V = unknown>(kind?: Kind, group?: string): Promise<OutboxEntry<V>[]> {
  const owner = session.owner();
  return (await all()).filter(
    (e) => e.owner === owner && (!kind || e.kind === kind) && (!group || e.group === group),
  ) as OutboxEntry<V>[];
}

/** Unsent changes waiting on this device for another teacher or school. */
export async function countOthers(): Promise<number> {
  const owner = session.owner();
  return (await all()).filter((e) => e.owner !== owner).length;
}

/** Remove sent entries. One changed while being sent stays, now based on the value just saved. */
export const removeSent = (sent: OutboxEntry[]) =>
  withEntries(sent, (saved, entry) => (saved.id === entry.id ? null : { ...saved, base: entry.value }));

export const markConflicts = (found: { entry: OutboxEntry; current: unknown }[]) => {
  const current = new Map(found.map((f) => [keyOf(f.entry), f.current]));
  return withEntries(found.map((f) => f.entry), (saved) => ({ ...saved, conflict: { current: current.get(keyOf(saved)) } }));
};

/** Settle a conflict: send the teacher's value over the server's, or drop it. */
export const resolveConflict = (entry: OutboxEntry, keep: "mine" | "theirs") =>
  withEntries([entry], (saved) =>
    keep === "mine" && saved.conflict ? { ...saved, base: saved.conflict.current, conflict: undefined } : null,
  );

export const discard = (entries: OutboxEntry[]) => withEntries(entries, () => null);
