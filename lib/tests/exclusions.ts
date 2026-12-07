import type { LogDoc } from "./report";

/**
 * Participants left out of the study analysis, with why.
 *
 * Their data is never deleted: every event stays in Firestore, the dashboard
 * lists them under Data quality › Excluded and in AI usage monitoring, and
 * participants.csv keeps them with `excluded` / `exclusion_reason` columns
 * (the API's ?excluded=1 still puts them back into the figures). There are no
 * automatic thresholds: each case is reviewed and approved by the team.
 *
 * Kept in code rather than the database so every change is reviewed in a pull
 * request and costs no reads. Each entry was approved by the research team
 * after reviewing the evidence (the reason says what it was).
 */

export type ExclusionCategory = "timed-out" | "minimal-effort" | "ai-use";

export type Exclusion = {
  id: string;
  category: ExclusionCategory;
  reason: string;
  /** When the team approved it (YYYY-MM-DD). */
  approved: string;
};

export const EXCLUSION_LABELS: Record<ExclusionCategory, string> = {
  "timed-out": "Timed out",
  "minimal-effort": "Minimal effort",
  "ai-use": "Clear AI use",
};

export const EXCLUSIONS: Exclusion[] = [
  {
    id: "69ab73e18d186d5aefe45bd3",
    category: "minimal-effort",
    reason:
      "Pre-test in 0.9 min and post-test in 0.6 min; written explanations averaged 18 and 9 characters.",
    approved: "2026-11-29",
  },
  {
    id: "69edb5b9c3b82c709c528040",
    category: "timed-out",
    reason: "252 minutes in total, 108 of them on the pre-test.",
    approved: "2026-11-29",
  },
  {
    id: "656b60492a4c0dfb7da33db6",
    category: "ai-use",
    reason:
      "3,026 characters pasted across 11 answers, including both the pre-test and the post-test.",
    approved: "2026-11-29",
  },
];

const BY_ID = new Map(EXCLUSIONS.map((e) => [e.id, e]));

export function exclusionFor(subjectId: string | null | undefined): Exclusion | null {
  return (subjectId && BY_ID.get(subjectId)) || null;
}

/** Every event of non-excluded participants. */
export function dropExcluded(docs: LogDoc[]): LogDoc[] {
  return docs.filter((d) => !exclusionFor(d.subject_id));
}
