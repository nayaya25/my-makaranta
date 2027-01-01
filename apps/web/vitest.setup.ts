import "@testing-library/jest-dom/vitest";
// Register a fresh in-memory IndexedDB for every test file.
import "fake-indexeddb/auto";

// Newer Node versions define an unusable localStorage global that hides jsdom's.
if (!globalThis.localStorage) {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    },
  });
}
