"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Card, PageContainer, PageHeader, Spinner, EmptyState, cn } from "@mymakaranta/ui";
import { api, ApiError, type AcademicYear, type Class, type ClassLevel, type Gradebook, type SubjectAssignment } from "@/lib/api";
import { computeRow } from "@/lib/gradebook";
import { discard, listOutbox, resolveConflict } from "@/lib/offline/outbox";
import { getRead, readThrough } from "@/lib/offline/reads";
import {
  loadGradebook,
  MY_SHEETS,
  queueScore,
  savedGradebook,
  scoreRows,
  sheetKey,
  sheetOf,
  type Score,
  type ScoreEntry,
  type ScoreRow,
  type ScoreSheet,
} from "@/lib/offline/scores";
import { syncer } from "@/lib/offline/syncer";
import { useOfflineSync } from "@/lib/offline/useOfflineSync";
import { ClipboardList } from "lucide-react";
import Link from "next/link";
import { ScoreCell } from "./score-cell";

const SELECT = "h-9 rounded-input border border-ink-300 dark:border-white/15 bg-surface dark:bg-surface-dark px-2 text-small";
const shown = (score: Score) => score ?? "blank";

export default function GradebookPage() {
  const [classes, setClasses] = useState<Class[]>([]);
  const [classLevels, setClassLevels] = useState<ClassLevel[]>([]);
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [assignments, setAssignments] = useState<SubjectAssignment[]>([]);
  const [classId, setClassId] = useState("");
  const [termId, setTermId] = useState("");
  const [pickedSubject, setPickedSubject] = useState("");

  const [book, setBook] = useState<Gradebook | null>(null);
  const [rows, setRows] = useState<ScoreRow[]>([]);
  const [conflicts, setConflicts] = useState<ScoreEntry[]>([]);
  const [fromSavedCopy, setFromSavedCopy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const sync = useOfflineSync();

  const terms = useMemo(
    () => years.flatMap((y) => (y.terms ?? []).flatMap((t) =>
      t.id ? [{ id: t.id, yearId: y.id, label: `${y.name} · Term ${t.number}`, isCurrent: !!t.isCurrent }] : [])),
    [years],
  );
  const yearId = terms.find((t) => t.id === termId)?.yearId;

  const subjects = useMemo(() => {
    const byId = new Map<string, string>();
    for (const a of assignments) if (a.classId === classId && a.subject) byId.set(a.subject.id, a.subject.name);
    return [...byId].map(([id, name]) => ({ id, name }));
  }, [assignments, classId]);
  const subjectId = (subjects.find((s) => s.id === pickedSubject) ?? subjects[0])?.id ?? "";

  const isEarlyYears = useMemo(() => {
    const levelId = classes.find((c) => c.id === classId)?.classLevelId;
    return !!classLevels.find((l) => l.id === levelId)?.isEarlyYears;
  }, [classes, classId, classLevels]);

  const fail = useCallback((e: unknown, otherwise: string) => {
    setError(e instanceof ApiError ? e.message : otherwise);
    setLoading(false);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [cs, ys, ls, mine] = await Promise.all([
          readThrough("classes", api.listClasses),
          readThrough("years", api.listAcademicYears),
          readThrough("class-levels", api.listClassLevels),
          getRead<ScoreSheet[]>(MY_SHEETS),
        ]);
        setClasses(cs.data);
        setYears(ys.data);
        setClassLevels(ls.data);
        const all = ys.data.flatMap((y) => y.terms ?? []).filter((t) => t.id);
        // Open on the teacher's own class: offline, it is the one saved on the phone.
        setClassId(mine?.[0]?.classId ?? cs.data[0]?.id ?? "");
        setPickedSubject(mine?.[0]?.subjectId ?? "");
        setTermId((all.find((t) => t.isCurrent) ?? all[0])?.id ?? "");
        if (!cs.data.length || !all.length) setLoading(false);
      } catch (e) {
        fail(e, "Could not load your classes. Connect to the internet once to save them on this device.");
      }
    })();
  }, [fail]);

  useEffect(() => {
    if (!yearId) return;
    let current = true;
    setAssignments([]);
    setLoading(true);
    readThrough(`assignments|${yearId}`, () => api.listSubjectAssignments("", yearId))
      .then(({ data }) => {
        if (!current) return;
        setAssignments(data);
        if (!data.length) setLoading(false);
      })
      .catch((e) => current && fail(e, "Could not load subjects. Connect to the internet to open this term."));
    return () => { current = false; };
  }, [yearId, fail]);

  const sheet = useMemo(() => ({ classId, subjectId, termId }), [classId, subjectId, termId]);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;

  const show = useCallback(async (of: ScoreSheet, latest: Gradebook) => {
    const next = await scoreRows(of, latest);
    if (sheetRef.current !== of) return;
    setBook(latest);
    setRows(next.rows);
    setConflicts(next.conflicts);
  }, []);

  const refresh = useCallback(async () => {
    const latest = (await savedGradebook(sheet)) ?? book;
    if (latest) await show(sheet, latest);
  }, [sheet, book, show]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  const load = useCallback(async () => {
    setError(null);
    setBook(null);
    setRows([]);
    setConflicts([]);
    if (!sheet.classId || !sheet.subjectId || !sheet.termId) return;
    setLoading(true);
    try {
      const { data, saved } = await loadGradebook(sheet);
      if (sheetRef.current !== sheet) return;
      setFromSavedCopy(saved);
      await show(sheet, data);
      if (sheetRef.current === sheet) setLoading(false);
    } catch (e) {
      if (sheetRef.current === sheet) fail(e, "This class and subject is not saved on this device. Connect to the internet to open it.");
    }
  }, [sheet, show, fail]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => { if (sync.sentCount) void refreshRef.current(); }, [sync.sentCount]);

  // Back online with everything sent: replace the saved copy without clearing what is on screen.
  const canRefresh = fromSavedCopy && sync.online && sync.state === "idle";
  useEffect(() => {
    if (!canRefresh) return;
    loadGradebook(sheet)
      .then(async ({ data, saved }) => {
        if (saved || sheetRef.current !== sheet) return;
        await show(sheet, data);
        setFromSavedCopy(false);
      })
      .catch((err) => console.error("[offline] could not refresh scores", err));
  }, [canRefresh, sheet, show]);

  // Leaving the app does not blur the box being typed in, so its score would be lost.
  useEffect(() => {
    const saveTyped = () => {
      if (document.visibilityState === "hidden" && document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    };
    document.addEventListener("visibilitychange", saveTyped);
    return () => document.removeEventListener("visibilitychange", saveTyped);
  }, []);

  const saveScore = async (row: ScoreRow, typeId: string, value: Score) => {
    try {
      await queueScore(sheet, row.studentId, typeId, value, row.seen[typeId] ?? null);
      setError(null);
    } catch (e) {
      console.error("[offline] failed to save a score", e);
      setError("Could not save on this device. Check that it has free space, then try again.");
      throw e;
    }
    await refreshRef.current();
    void syncer.changed("scores", sheetKey(sheet));
  };

  const settle = async (entry: ScoreEntry, keep: "mine" | "theirs") => {
    await resolveConflict(entry, keep);
    await refreshRef.current();
    await syncer.changed("scores", entry.group);
  };

  const open = (group: string) => {
    const to = sheetOf(group);
    setClassId(to.classId);
    setTermId(to.termId);
    setPickedSubject(to.subjectId);
  };

  const group = sheetKey(sheet);
  const refusals = sync.rejections.filter((r) => r.kind === "scores");
  const refusal = refusals.find((r) => r.group === group);
  const elsewhere = [...new Set([...sync.conflictGroups, ...refusals.map((r) => r.group)])].filter((g) => g !== group);
  const sheetName = (g: string) => {
    const of = sheetOf(g);
    const subject = assignments.find((a) => a.subjectId === of.subjectId)?.subject?.name ?? "another subject";
    return `${classes.find((c) => c.id === of.classId)?.name ?? "Another class"}, ${subject}`;
  };
  const discardRefused = async () => {
    await discard(await listOutbox("scores", group));
    await refreshRef.current();
    await syncer.changed("scores", group);
  };

  const noSubjects = !subjectId && !error && (assignments.length > 0 || !loading);
  const types = book?.assessmentTypes ?? [];
  const status = !sync.online
    ? `${sync.pendingCount} saved on this device`
    : sync.state === "error"
      ? "Sync failed — retrying"
      : sync.state === "syncing"
        ? `Syncing ${sync.pendingCount}…`
        : sync.pendingCount === 0 && sync.sentCount > 0
          ? "All scores sent"
          : "";

  return (
    <PageContainer>
      <PageHeader
        title="Gradebook"
        description="Record assessment scores for a class and subject. Scores save as you type."
        actions={!sync.online ? <Badge tone="warning">Offline — saved on this device</Badge> : undefined}
      />

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="text-small text-ink-500 flex flex-col gap-1">Class
          <select value={classId} onChange={(e) => setClassId(e.target.value)} className={SELECT}>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="text-small text-ink-500 flex flex-col gap-1">Term
          <select value={termId} onChange={(e) => setTermId(e.target.value)} className={SELECT}>
            {terms.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        {!isEarlyYears && (
          <>
            <label className="text-small text-ink-500 flex flex-col gap-1">Subject
              <select value={subjectId} onChange={(e) => setPickedSubject(e.target.value)} className={SELECT}>
                {subjects.length === 0 && <option value="">No subjects assigned</option>}
                {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <span aria-live="polite" className={cn("ml-auto text-caption tabular-nums",
              sync.state === "error" ? "text-error" : !sync.online ? "text-warning" : "text-ink-500")}>
              {status}
            </span>
          </>
        )}
      </div>

      {error && <p role="alert" className="mb-4 text-small text-error">{error}</p>}

      {refusal && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 text-small text-error">
          <span>The school did not accept these scores: {refusal.message}</span>
          <Button size="sm" variant="outline" onClick={() => void syncer.changed("scores", group)}>Try again</Button>
          <Button size="sm" variant="outline" onClick={() => void discardRefused()}>Discard my unsent scores</Button>
        </div>
      )}

      {conflicts.length > 0 && (
        <Card role="alert" className="mb-4 flex flex-col gap-2 p-4 text-small">
          <p className="font-medium">Someone else changed these scores. Choose which to keep.</p>
          {conflicts.map((c) => {
            const [studentId, typeId] = c.item.split("|");
            return (
              <div key={c.item} className="flex flex-wrap items-center gap-2">
                <span>
                  {rows.find((r) => r.studentId === studentId)?.name ?? "Pupil no longer in class"}, {types.find((t) => t.id === typeId)?.name}:
                  you entered {shown(c.value)}, school has {shown(c.conflict?.current ?? null)}
                </span>
                <Button size="sm" variant="outline" onClick={() => void settle(c, "mine")}>Use mine</Button>
                <Button size="sm" variant="outline" onClick={() => void settle(c, "theirs")}>Keep school&apos;s</Button>
              </div>
            );
          })}
        </Card>
      )}

      {elsewhere.map((g) => (
        <p key={g} role="status" className="mb-3 text-small text-error">
          Scores need your attention in <button className="underline" onClick={() => open(g)}>{sheetName(g)}</button>
        </p>
      ))}

      {sync.othersPending > 0 && (
        <p role="status" className="mb-3 text-small text-ink-500">
          Unsent entries on this device from another account: {sync.othersPending}. They will send when that
          teacher signs in here.
        </p>
      )}

      {fromSavedCopy && book && (
        <p role="status" className="mb-3 text-small text-ink-500">
          Using the scores saved on this device. Changes made on other devices will show once you reconnect.
        </p>
      )}

      {isEarlyYears ? (
        <div className="flex flex-col items-center gap-3">
          <EmptyState icon={<ClipboardList size={28} />} title="Early Years class"
            description="This class uses developmental assessment. Use the Skills page to record EY ratings." />
          <Link href="/skills">
            <Button variant="outline" size="sm">Go to Skills page</Button>
          </Link>
        </div>
      ) : noSubjects ? (
        <EmptyState icon={<ClipboardList size={28} />} title="No subjects"
          description="No subjects are assigned to this class for the selected term." />
      ) : loading ? (
        <div className="flex justify-center py-16"><Spinner size="lg" /></div>
      ) : !book ? null : types.length === 0 ? (
        <div className="flex flex-col items-center gap-3">
          <EmptyState icon={<ClipboardList size={28} />} title="No assessment structure"
            description="Configure assessment components before recording scores." />
          <Link href="/settings/assessment">
            <Button variant="outline" size="sm">Go to Settings → Assessment</Button>
          </Link>
        </div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<ClipboardList size={28} />} title="No students"
          description="This class has no enrolled students for the selected term." />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-small">
              <thead>
                <tr className="border-b border-ink-1000/[0.08] bg-ink-1000/[0.02] text-left dark:border-white/10 dark:bg-white/[0.03]">
                  <th className="px-4 py-2.5 text-caption font-semibold uppercase tracking-wide text-ink-500">Student</th>
                  {types.map((t) => <th key={t.id} className="px-2 py-2.5 text-center text-caption font-semibold uppercase tracking-wide text-ink-500">{t.name}<span className="ml-0.5 normal-case text-ink-500/70">/{t.maxScore}</span></th>)}
                  <th className="px-2 py-2.5 text-center text-caption font-semibold uppercase tracking-wide text-ink-500">Total</th>
                  <th className="px-2 py-2.5 text-center text-caption font-semibold uppercase tracking-wide text-ink-500">Grade</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const res = computeRow(r.values, book.gradeBoundaries);
                  return (
                    <tr key={`${group}|${r.studentId}`} className="border-t border-ink-1000/[0.06] dark:border-white/[0.06]">
                      <td className="whitespace-nowrap px-4 py-2 font-medium text-ink-1000 dark:text-ink-100">{r.name}</td>
                      {types.map((t) => (
                        <td key={t.id} className="px-2 py-2 text-center">
                          <ScoreCell label={`${r.name} ${t.name}`} max={t.maxScore} value={r.values[t.id] ?? null}
                            onSave={(value) => saveScore(r, t.id, value)} />
                        </td>
                      ))}
                      <td className="px-2 py-2 text-center font-semibold tabular-nums text-ink-1000 dark:text-ink-100">{res.total}</td>
                      <td className="px-2 py-2 text-center">{res.grade ? <Badge tone="info">{res.grade}</Badge> : <span className="text-ink-500">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </PageContainer>
  );
}
