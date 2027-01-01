import { api } from "@/lib/api";
import { DOWNLOADED_KEYS, session } from "@/lib/auth";
import { saveRegister } from "./attendance";
import { saveRead } from "./reads";
import { MY_SHEETS, saveGradebook } from "./scores";

/** Run a download once a day per sign-in, to spare data. A dropped connection is retried on the next load. */
async function onceADay(key: string, today: string, download: (signedOut: () => boolean) => Promise<void>) {
  if (localStorage.getItem(key) === today) return;
  const token = session.token();
  const signedOut = () => session.token() !== token;
  try {
    await download(signedOut);
    if (!signedOut()) localStorage.setItem(key, today);
  } catch {
    // Keep what was saved.
  }
}

/** Save every class list so any register opens without signal. */
export const warmRegisters = (today: string) =>
  onceADay(DOWNLOADED_KEYS.registers, today, async (signedOut) => {
    const owner = session.owner();
    const classes = await api.listClasses();
    await saveRead("classes", classes, owner);
    for (const c of classes) {
      if (signedOut()) return;
      await saveRegister(c.id, today);
    }
  });

/** Save the teacher's own gradebooks for this term, and the lists needed to choose between them. */
export const warmGradebooks = (today: string) =>
  onceADay(DOWNLOADED_KEYS.gradebooks, today, async (signedOut) => {
    const owner = session.owner();
    const [classes, levels, years, books] = await Promise.all([
      api.listClasses(),
      api.listClassLevels(),
      api.listAcademicYears(),
      api.getMyGradebooks(),
    ]);
    await saveRead("classes", classes, owner);
    await saveRead("class-levels", levels, owner);
    await saveRead("years", years, owner);
    for (const year of years.filter((y) => y.terms?.some((t) => t.isCurrent))) {
      await saveRead(`assignments|${year.id}`, await api.listSubjectAssignments("", year.id), owner);
    }
    await saveRead(MY_SHEETS, books.map(({ gradebook: _, ...sheet }) => sheet), owner);
    for (const { gradebook, ...sheet } of books) {
      if (signedOut()) return;
      await saveGradebook(sheet, gradebook);
    }
  });

/** Ask the service worker to save a page and its code. */
export async function warmPage(url: "/attendance" | "/gradebook"): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.ready;
  reg.active?.postMessage({ type: "SAVE_PAGE", url });
}
