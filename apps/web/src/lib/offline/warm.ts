import { api } from "@/lib/api";
import { REGISTERS_SAVED_KEY, session } from "@/lib/auth";
import { cacheClasses, cacheRoster } from "./roster-cache";

const REGISTER_PAGE = "/attendance";

/** Save every class list so any register opens without signal. Runs once a day to spare data. */
export async function warmRegisters(today: string): Promise<void> {
  if (localStorage.getItem(REGISTERS_SAVED_KEY) === today) return;
  const token = session.token();
  try {
    const classes = await api.listClasses();
    if (session.token() !== token) return;
    await cacheClasses(classes);
    for (const c of classes) {
      const roster = await api.getClassAttendance(c.id, today);
      if (session.token() !== token) return; // signed out or switched mid-download
      await cacheRoster(c.id, roster);
    }
    if (session.token() !== token) return;
    localStorage.setItem(REGISTERS_SAVED_KEY, today);
  } catch {
    // Connection dropped: keep what was saved and retry on the next app load.
  }
}

/** Ask the service worker to save the register page and its code. */
export async function warmRegisterPage(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.ready;
  reg.active?.postMessage({ type: "SAVE_PAGE", url: REGISTER_PAGE });
}
