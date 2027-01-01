import type { AuthUser } from "./api";

const TOKEN_KEY = "mm.token";
const USER_KEY = "mm.user";
const PERMISSIONS_KEY = "mm.permissions";
/** Day each download last finished. Reset per login, as phones are shared between teachers. */
export const DOWNLOADED_KEYS = { registers: "mm.registersSaved", gradebooks: "mm.gradebooksSaved" };

/** A context switch issues a token for another school, so the token decides which school is active. */
function tokenSchool(token: string): string | null {
  try {
    const part = token.split(".")[1] ?? "";
    const claims = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return claims.sch ?? claims.schoolId ?? null;
  } catch {
    return null;
  }
}

export const session = {
  save(token: string, user: AuthUser) {
    localStorage.removeItem(PERMISSIONS_KEY);
    Object.values(DOWNLOADED_KEYS).forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify({ ...user, schoolId: tokenSchool(token) ?? user.schoolId }));
  },
  token: () => (typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY)),
  user(): AuthUser | null {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  },
  /** Phones are shared, so offline data is stored under the user and school it belongs to. */
  owner(): string | null {
    const user = session.user();
    return user && `${user.schoolId}|${user.id}`;
  },
  /** Saved so menus still work offline. The API remains the real permission check. */
  savePermissions(keys: string[]) {
    localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(keys));
  },
  permissions(): string[] {
    const raw = localStorage.getItem(PERMISSIONS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  },
  clear() {
    localStorage.removeItem(PERMISSIONS_KEY);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
};
