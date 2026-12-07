import type { LogDoc } from "./report";
import { collectSubmissions } from "./report";
import { fullFlowSubjects, minutesPerPhase } from "./export";
import { exclusionFor, type ExclusionCategory } from "./exclusions";
import { EFFORT_MAX_MINUTES, EFFORT_MIN_AVG_CHARS, WRITTEN_ANSWERS } from "./pretest-gate";

/**
 * Post-test effort check (dashboard, 2026-12-07): the pre-test's minimal-effort
 * rule applied to the post-test, as a flag for the team to review. Nothing is
 * excluded automatically: a rushed post-test would otherwise read as a drop in
 * learning.
 *
 * Flagged when the post-test took under EFFORT_MAX_MINUTES AND the three
 * written explanations average under EFFORT_MIN_AVG_CHARS characters (both,
 * as in the pre-test gate). Post-test time is time on the post-test page(s)
 * (minutesPerPhase), the same figure the Time section shows.
 */

export type PosttestEffortRow = {
  subjectId: string;
  arm: string | null;
  excluded: ExclusionCategory | null;
  minutes: number | null;
  avgChars: number;
};

export type PosttestEffort = {
  maxMinutes: number;
  minAvgChars: number;
  /** Completers checked (not stopped), and those flagged. */
  checked: number;
  flagged: PosttestEffortRow[];
};

export function buildPosttestEffort(docs: LogDoc[], stopped: Set<string> = new Set()): PosttestEffort {
  const completers = [...fullFlowSubjects(docs)].filter((s) => !stopped.has(s)).sort();
  const bySubject = new Map<string, LogDoc[]>();
  const arms = new Map<string, string>();
  for (const d of docs) {
    if (!d.subject_id) continue;
    bySubject.set(d.subject_id, [...(bySubject.get(d.subject_id) ?? []), d]);
    const c = d.event === "condition_assigned" ? d.data?.condition : undefined;
    if (typeof c === "string") arms.set(d.subject_id, c);
  }
  const posts = new Map(
    collectSubmissions(docs)
      .filter((s) => s.testId === "posttest")
      .map((s) => [s.subjectId, s])
  );

  const flagged: PosttestEffortRow[] = [];
  for (const subjectId of completers) {
    const post = posts.get(subjectId);
    if (!post) continue;
    const m = minutesPerPhase(bySubject.get(subjectId) ?? []).posttest;
    const minutes = m > 0 ? m : null;
    const lengths = WRITTEN_ANSWERS.map(({ itemId, field }) => (post.answers[itemId]?.[field] ?? "").trim().length);
    const avgChars = lengths.reduce((s, n) => s + n, 0) / lengths.length;
    if (minutes != null && minutes < EFFORT_MAX_MINUTES && avgChars < EFFORT_MIN_AVG_CHARS) {
      flagged.push({
        subjectId,
        arm: arms.get(subjectId) ?? null,
        excluded: exclusionFor(subjectId)?.category ?? null,
        minutes,
        avgChars,
      });
    }
  }
  return {
    maxMinutes: EFFORT_MAX_MINUTES,
    minAvgChars: EFFORT_MIN_AVG_CHARS,
    checked: completers.filter((s) => posts.has(s)).length,
    flagged,
  };
}
