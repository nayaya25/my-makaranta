import { api, type Gradebook } from "@/lib/api";
import { session } from "@/lib/auth";
import { addToOutbox, listOutbox, type OutboxEntry } from "./outbox";
import { getRead, readThrough, saveRead } from "./reads";
import type { Handler } from "./syncer";

export interface ScoreSheet {
  classId: string;
  subjectId: string;
  termId: string;
}
/** null is a blank score. */
export type Score = number | null;
export type ScoreEntry = OutboxEntry<Score>;

export const sheetKey = (s: ScoreSheet) => `${s.classId}|${s.subjectId}|${s.termId}`;
export function sheetOf(group: string): ScoreSheet {
  const [classId = "", subjectId = "", termId = ""] = group.split("|");
  return { classId, subjectId, termId };
}
/** Read key for the class and subject sheets the teacher is assigned this term. */
export const MY_SHEETS = "my-sheets";
const readKey = (group: string) => `gradebook|${group}`;
const cell = (studentId: string, typeId: string) => `${studentId}|${typeId}`;

export const queueScore = (sheet: ScoreSheet, studentId: string, typeId: string, value: Score, seen: Score) =>
  addToOutbox<Score>({ kind: "scores", group: sheetKey(sheet), item: cell(studentId, typeId), value, base: seen });

export const saveGradebook = (sheet: ScoreSheet, book: Gradebook) => saveRead(readKey(sheetKey(sheet)), book);

export const loadGradebook = (sheet: ScoreSheet) =>
  readThrough(readKey(sheetKey(sheet)), () => api.getScores(sheet.classId, sheet.subjectId, sheet.termId));

export const savedGradebook = (sheet: ScoreSheet) => getRead<Gradebook>(readKey(sheetKey(sheet)));

export interface ScoreRow {
  studentId: string;
  name: string;
  /** What the server last said, which is what a new change is compared against. */
  seen: Record<string, number>;
  /** What the teacher sees: server scores with unsent changes on top. */
  values: Record<string, number>;
}

/** Rows to show, plus changes the server refused because someone else changed the same score. */
export async function scoreRows(sheet: ScoreSheet, book: Gradebook): Promise<{ rows: ScoreRow[]; conflicts: ScoreEntry[] }> {
  const unsent = await listOutbox<Score>("scores", sheetKey(sheet));
  const byCell = new Map(unsent.map((e) => [e.item, e.value]));
  const rows = book.students.map((s) => {
    const values = { ...s.scores };
    for (const { id } of book.assessmentTypes) {
      const value = byCell.get(cell(s.studentId, id));
      if (value === null) delete values[id];
      else if (value !== undefined) values[id] = value;
    }
    return { studentId: s.studentId, name: `${s.firstName} ${s.lastName}`, seen: s.scores, values };
  });
  return { rows, conflicts: unsent.filter((e) => e.conflict) };
}

function withScores(book: Gradebook, changes: { item: string; value: Score }[]): Gradebook {
  const byCell = new Map(changes.map((c) => [c.item, c.value]));
  const students = book.students.map((s) => {
    const scores = { ...s.scores };
    for (const { id } of book.assessmentTypes) {
      const value = byCell.get(cell(s.studentId, id));
      if (value === null) delete scores[id];
      else if (value !== undefined) scores[id] = value;
    }
    return { ...s, scores };
  });
  return { ...book, students };
}

async function updateSaved(group: string, changes: { item: string; value: Score }[]): Promise<void> {
  const book = await getRead<Gradebook>(readKey(group));
  if (book && changes.length) await saveRead(readKey(group), withScores(book, changes));
}

/** Scores sent from this phone. One may have been saved though its reply was lost or is not on screen yet. */
const sentFromHere = new Map<string, Set<Score>>();

async function post(group: string, entries: ScoreEntry[]) {
  const { conflicts = [] } = await api.saveScores({
    ...sheetOf(group),
    scores: entries.map((e) => {
      const [studentId = "", assessmentTypeId = ""] = e.item.split("|");
      return { studentId, assessmentTypeId, value: e.value, base: e.base ?? null };
    }),
  });
  return conflicts.map((c) => ({ item: cell(c.studentId, c.assessmentTypeId), value: c.current }));
}

export const scoresHandler: Handler<Score> = {
  async send(group, entries) {
    const sentTo = (item: string) => {
      const key = `${session.owner()}|${group}|${item}`;
      return sentFromHere.get(key) ?? sentFromHere.set(key, new Set()).get(key)!;
    };
    entries.forEach((e) => sentTo(e.item).add(e.value));
    let current = await post(group, entries);

    const own = new Map(current.filter((c) => sentTo(c.item).has(c.value)).map((c) => [c.item, c.value]));
    if (own.size) {
      const again = entries.filter((e) => own.has(e.item)).map((e) => ({ ...e, base: own.get(e.item) }));
      current = [...current.filter((c) => !own.has(c.item)), ...(await post(group, again))];
    }
    await updateSaved(group, current);
    return { conflicts: new Map(current.map((c) => [c.item, c.value])) };
  },
  saved: updateSaved,
};
