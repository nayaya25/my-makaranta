import type { AuthUser } from "./api";

const TOKEN_KEY = "mm.token";
const USER_KEY = "mm.user";
const PERMISSIONS_KEY = "mm.permissions";
/** Day the class lists were last saved. Reset per login, as phones are shared between teachers. */
export const REGISTERS_SAVED_KEY = "mm.registersSaved";

export const session = {
  save(token: string, user: AuthUser) {
    localStorage.removeItem(PERMISSIONS_KEY);
    localStorage.removeItem(REGISTERS_SAVED_KEY);
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  token: () => (typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY)),
  user(): AuthUser | null {
    if (typeof window === "undefined") return null;
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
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
