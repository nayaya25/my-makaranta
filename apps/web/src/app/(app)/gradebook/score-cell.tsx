"use client";

import { useState } from "react";
import { cn } from "@mymakaranta/ui";
import type { Score } from "@/lib/offline/scores";

/** The score typed, null for blank, or undefined when it is not a whole number from 0 to `max`. */
export function parseScore(text: string, max: number): Score | undefined {
  const typed = text.trim();
  if (typed === "") return null;
  return /^\d+$/.test(typed) && Number(typed) <= max ? Number(typed) : undefined;
}

interface Props {
  label: string;
  max: number;
  value: Score;
  onSave: (value: Score) => Promise<void>;
}

/** Saves when the teacher leaves the box. Text that is not a valid score stays, marked red and unsaved. */
export function ScoreCell({ label, max, value, onSave }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const bad = draft !== null && parseScore(draft, max) === undefined;

  const save = async () => {
    if (draft === null) return;
    const score = parseScore(draft, max);
    if (score === undefined) return;
    try {
      if (score !== value) await onSave(score);
      setDraft((now) => (now === draft ? null : now));
    } catch {
      // The page says why; the typed text stays.
    }
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      aria-invalid={bad}
      title={bad ? `Enter a whole number from 0 to ${max}` : undefined}
      value={draft ?? value ?? ""}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void save()}
      className={cn(
        "h-9 w-16 rounded-input border bg-surface px-2 text-center tabular-nums dark:bg-surface-dark",
        bad ? "border-error text-error" : "border-ink-300 dark:border-white/15",
      )}
    />
  );
}
