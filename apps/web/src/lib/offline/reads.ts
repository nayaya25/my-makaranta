import { openOfflineDb, READS } from "./db";
import { session } from "@/lib/auth";

const SLOW_NETWORK_MS = 6000;

/** Saved data is only readable by the account that saved it. Failing to save never breaks the screen. */
export async function saveRead<T>(key: string, value: T, owner = session.owner()): Promise<void> {
  // A download that outlives its session must not be saved under the next teacher.
  if (!owner || owner !== session.owner()) return;
  try {
    const db = await openOfflineDb();
    await db.put(READS, value, `${owner}|${key}`);
    db.close();
  } catch (err) {
    console.error("[offline] could not save a copy", err);
  }
}

export async function getRead<T>(key: string): Promise<T | undefined> {
  const owner = session.owner();
  if (!owner) return undefined;
  try {
    const db = await openOfflineDb();
    const value = (await db.get(READS, `${owner}|${key}`)) as T | undefined;
    db.close();
    return value;
  } catch {
    return undefined;
  }
}

/** Remove saved data. Unsent changes are kept. Never blocks sign-in or sign-out. */
export async function clearReads(): Promise<void> {
  try {
    const db = await openOfflineDb();
    await db.clear(READS);
    db.close();
  } catch {
    // Owner keys still stop another account reading what is left.
  }
}

const refused = (err: unknown) => {
  const status = (err as { status?: number })?.status;
  return status !== undefined && status < 500;
};

export interface Read<T> {
  data: T;
  /** True when this is the saved copy, not fresh from the server. */
  saved: boolean;
}

/** Fresh data when the network allows, otherwise the saved copy. A refusal by the server is never hidden. */
export async function readThrough<T>(
  key: string,
  fetcher: () => Promise<T>,
  savedCopy: () => Promise<T | undefined> = () => getRead<T>(key),
): Promise<Read<T>> {
  const owner = session.owner();
  const fresh = fetcher().then(async (data) => {
    await saveRead(key, data, owner);
    return { data, saved: false };
  });
  fresh.catch(() => {}); // handled below, or no longer needed once the saved copy is shown
  const copy = await savedCopy();
  if (copy === undefined) return fresh;

  const slow = new Promise<Read<T>>((resolve) =>
    setTimeout(() => resolve({ data: copy, saved: true }), SLOW_NETWORK_MS),
  );
  try {
    return await Promise.race([fresh, slow]);
  } catch (err) {
    if (refused(err)) throw err;
    return { data: copy, saved: true };
  }
}
