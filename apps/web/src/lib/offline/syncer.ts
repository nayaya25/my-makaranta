import { session } from "@/lib/auth";
import { attendanceHandler } from "./attendance";
import { countOthers, listOutbox, markConflicts, removeSent, type Kind, type OutboxEntry } from "./outbox";
import { scoresHandler } from "./scores";

/** How one kind of change is sent. Add a kind here to make another screen work offline. */
export interface Handler<V> {
  /** Send one group. `conflicts` maps items the server did not save to its current value. */
  send(group: string, entries: OutboxEntry<V>[]): Promise<{ superseded?: number; conflicts?: Map<string, V> }>;
  /** Update the saved copy, so sent changes still show if the signal drops again. */
  saved(group: string, entries: OutboxEntry<V>[]): Promise<void>;
}

const HANDLERS: Record<Kind, Handler<unknown>> = {
  attendance: attendanceHandler as Handler<unknown>,
  scores: scoresHandler as Handler<unknown>,
};

export type SyncState = "idle" | "syncing" | "offline" | "error";

export interface Rejection {
  kind: Kind;
  group: string;
  message: string;
}

export interface SyncSnapshot {
  online: boolean;
  state: SyncState;
  pendingCount: number;
  othersPending: number;
  /** Groups holding scores that need the teacher to choose. */
  conflictGroups: string[];
  /** Groups the server refused, e.g. results already released. Held until retried, changed or discarded. */
  rejections: Rejection[];
  superseded: number; // sent marks the school already had a newer version of
  sentCount: number; // rises with each batch sent, so screens know to refresh
}

type Listener = (s: SyncSnapshot) => void;

const RETRY_MS = [2000, 4000, 8000, 30000, 60000];
const MAX_BATCH = 200;
// Signed out, timed out or too many requests: trying again can work.
const RETRYABLE = new Set([401, 408, 429]);

const isOnline = () => (typeof navigator === "undefined" ? true : navigator.onLine);
const groupKey = (e: { kind: Kind; group: string }) => `${e.kind}|${e.group}`;

function batches(entries: OutboxEntry[]): OutboxEntry[][] {
  const groups = new Map<string, OutboxEntry[]>();
  for (const e of entries) groups.set(groupKey(e), [...(groups.get(groupKey(e)) ?? []), e]);
  return [...groups.values()].flatMap((g) =>
    Array.from({ length: Math.ceil(g.length / MAX_BATCH) }, (_, i) => g.slice(i * MAX_BATCH, (i + 1) * MAX_BATCH)),
  );
}

function createSyncer() {
  let snapshot: SyncSnapshot = {
    online: isOnline(),
    state: "idle",
    pendingCount: 0,
    othersPending: 0,
    conflictGroups: [],
    rejections: [],
    superseded: 0,
    sentCount: 0,
  };
  const listeners = new Set<Listener>();
  let flushing = false;
  let initialized = false;
  let lastOwner: string | null = null;
  let retry = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  function emit(patch: Partial<SyncSnapshot>) {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((l) => l(snapshot));
  }

  const isRejected = (e: OutboxEntry) => snapshot.rejections.some((r) => groupKey(r) === groupKey(e));
  const sendable = (entries: OutboxEntry[]) => entries.filter((e) => !e.conflict && !isRejected(e));

  function forgetLastTeacher() {
    if (session.owner() === lastOwner) return;
    lastOwner = session.owner();
    emit({ superseded: 0, rejections: [] });
  }

  async function refresh(): Promise<void> {
    forgetLastTeacher();
    const [mine, othersPending] = await Promise.all([listOutbox(), countOthers()]);
    const conflictGroups = [...new Set(mine.filter((e) => e.conflict).map((e) => e.group))];
    emit({ pendingCount: mine.length, othersPending, conflictGroups, online: isOnline() });
  }

  /** Sends one batch. Returns false when it should be tried again later. */
  async function sendBatch(batch: OutboxEntry[]): Promise<boolean> {
    const { kind, group } = batch[0]!;
    try {
      const { superseded = 0, conflicts = new Map<string, unknown>() } = await HANDLERS[kind].send(group, batch);
      const sent = batch.filter((e) => !conflicts.has(e.item));
      await HANDLERS[kind].saved(group, sent);
      await removeSent(sent);
      await markConflicts(
        batch.filter((e) => conflicts.has(e.item)).map((entry) => ({ entry, current: conflicts.get(entry.item) })),
      );
      emit({ superseded: snapshot.superseded + superseded, sentCount: snapshot.sentCount + 1 });
      return true;
    } catch (err) {
      const { status, message } = err as { status?: number; message?: string };
      if (status === undefined || status >= 500 || RETRYABLE.has(status)) return false;
      const others = snapshot.rejections.filter((r) => groupKey(r) !== groupKey({ kind, group }));
      emit({ rejections: [...others, { kind, group, message: message ?? "The school's server refused this." }] });
      return true;
    }
  }

  async function flush(): Promise<void> {
    if (flushing) return;
    flushing = true;
    let sendMore = false;
    try {
      await refresh();
      const pending = sendable(await listOutbox());
      if (pending.length === 0) {
        emit({ state: isOnline() ? "idle" : "offline" });
        return;
      }
      if (!isOnline()) {
        emit({ state: "offline" });
        return;
      }
      emit({ state: "syncing" });
      let hadError = false;
      for (const batch of batches(pending)) {
        if (session.owner() !== batch[0]!.owner) break; // another teacher signed in part-way
        if (!(await sendBatch(batch))) hadError = true;
      }
      await refresh();
      if (hadError) {
        emit({ state: "error" });
        scheduleRetry();
      } else {
        retry = 0;
        sendMore = sendable(await listOutbox()).length > 0;
        emit({ state: sendMore ? "syncing" : "idle" });
      }
    } finally {
      flushing = false;
    }
    if (sendMore) await flush(); // changed while the last batch was being sent
  }

  function scheduleRetry() {
    if (retryTimer) clearTimeout(retryTimer);
    const delay = RETRY_MS[Math.min(retry, RETRY_MS.length - 1)] ?? 60000;
    retry += 1;
    retryTimer = setTimeout(() => void flush(), delay);
  }

  return {
    subscribe(l: Listener): () => void {
      listeners.add(l);
      l(snapshot);
      return () => listeners.delete(l);
    },
    getSnapshot: () => snapshot,
    refresh,
    flush,
    /** Call after changing the outbox. A group the server refused gets another try. */
    async changed(kind: Kind, group: string): Promise<void> {
      emit({ rejections: snapshot.rejections.filter((r) => groupKey(r) !== groupKey({ kind, group })) });
      await refresh();
      if (isOnline()) void flush();
    },
    init(): void {
      if (typeof window === "undefined") return;
      if (!initialized) {
        initialized = true;
        window.addEventListener("online", () => {
          emit({ online: true });
          void flush();
        });
        window.addEventListener("offline", () => emit({ online: false, state: "offline" }));
      }
      void flush();
    },
  };
}

export const syncer = createSyncer();
