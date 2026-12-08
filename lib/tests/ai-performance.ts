import type { GradedSubmission, LogDoc } from "./report";
import { isAiFlag, keystrokeAnswers, sectionOf } from "./ai-check";
import { fullFlowSubjects, minutesPerPhase } from "./export";
import { exclusionFor, type ExclusionCategory } from "./exclusions";
import { totalMinOf } from "./flow";

/**
 * AI use after the pre-test, next to performance and time (decided 2026-12-06).
 *
 * The pre-test gate already stops anyone who uses AI in the pre-test, so this
 * looks at what comes after it: the instruction and the post-test. A
 * participant is listed if any of their instruction or post-test answers is
 * flagged by the same rule as the "AI-use flags" section (ai-check isAiFlag):
 * from Dec 4 on, a paste from outside the page (even if deleted again, as the
 * pre-test gate counts it); older answers keep the earlier rule.
 *
 * Completers only, and not stopped. Excluded participants are listed and marked
 * — this is the one dashboard section where they appear.
 *
 * Time is shown against a per-arm baseline: the median of completers who used
 * no AI after the pre-test (not excluded, not stopped).
 */

export type AiUseSection = "instruction" | "posttest";

export type AiUseAnswer = {
  section: AiUseSection;
  step: string;
  qid: string;
  /** Logged before Dec 4: flagged by the earlier rule (2+ pastes or more characters than keys), not an outside paste. */
  oldRule: boolean;
};

export type AiMinutes = {
  pretest: number | null;
  instruction: number | null;
  posttest: number | null;
  total: number | null;
};

export type AiPerformanceRow = {
  subjectId: string;
  arm: string | null;
  excluded: ExclusionCategory | null;
  pre: number | null;
  post: number | null;
  max: number | null;
  gain: number | null;
  /** Each flagged answer, instruction first, then post-test. */
  where: AiUseAnswer[];
  minutes: AiMinutes;
};

export type AiTimeBaseline = Record<
  string,
  AiMinutes & {
    n: number;
    /** Average post − pre total over those with both tests graded, and how many that is. */
    gain: number | null;
    scored: number;
  }
>;

export type AiPerformance = {
  rows: AiPerformanceRow[];
  /** Per arm: median minutes of completers who used no AI after the pre-test. */
  baseline: AiTimeBaseline;
};

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Phase minutes as the Time card counts them; 0 means no time logged. */
function minutesOf(list: LogDoc[]): AiMinutes {
  const m = minutesPerPhase(list);
  const orNull = (v: number) => (v > 0 ? v : null);
  return {
    pretest: orNull(m.pretest),
    instruction: orNull(m.scenarios),
    posttest: orNull(m.posttest),
    total: totalMinOf(list),
  };
}

export function buildAiPerformance(
  docs: LogDoc[],
  /** Comparable pre/post grades (screening Q1a taken out). */
  graded: GradedSubmission[],
  /** Participants stopped by a gate or the one-sitting rule. */
  stopped: Set<string> = new Set()
): AiPerformance {
  const completers = [...fullFlowSubjects(docs)].filter((s) => !stopped.has(s)).sort();

  const bySubject = new Map<string, LogDoc[]>();
  const arms = new Map<string, string>();
  for (const d of docs) {
    if (!d.subject_id) continue;
    bySubject.set(d.subject_id, [...(bySubject.get(d.subject_id) ?? []), d]);
    const c = d.event === "condition_assigned" ? d.data?.condition : undefined;
    if (typeof c === "string") arms.set(d.subject_id, c);
  }

  const order: Record<AiUseSection, number> = { instruction: 0, posttest: 1 };
  const flagged = new Map<string, AiUseAnswer[]>();
  for (const a of keystrokeAnswers(docs)) {
    const section = sectionOf(a.step);
    if ((section !== "instruction" && section !== "posttest") || !isAiFlag(a)) continue;
    flagged.set(a.subjectId, [
      ...(flagged.get(a.subjectId) ?? []),
      { section, step: a.step, qid: a.qid, oldRule: a.outsidePastes == null },
    ]);
  }

  const result = (subjectId: string, testId: string) =>
    graded.find((g) => g.submission.subjectId === subjectId && g.submission.testId === testId)?.result;
  const gainOf = (subjectId: string) => {
    const pre = result(subjectId, "pretest");
    const post = result(subjectId, "posttest");
    return pre && post ? post.totalPoints - pre.totalPoints : null;
  };

  const rows = completers
    .filter((s) => flagged.has(s))
    .map((subjectId): AiPerformanceRow => {
      const pre = result(subjectId, "pretest");
      const post = result(subjectId, "posttest");
      return {
        subjectId,
        arm: arms.get(subjectId) ?? null,
        excluded: exclusionFor(subjectId)?.category ?? null,
        pre: pre?.totalPoints ?? null,
        post: post?.totalPoints ?? null,
        max: pre?.totalMaxPoints ?? post?.totalMaxPoints ?? null,
        gain: pre && post ? post.totalPoints - pre.totalPoints : null,
        where: [...flagged.get(subjectId)!].sort(
          (x, y) => order[x.section] - order[y.section] || x.qid.localeCompare(y.qid)
        ),
        minutes: minutesOf(bySubject.get(subjectId) ?? []),
      };
    });

  // Baseline: completers with no AI use after the pre-test, not excluded.
  const baseline: AiTimeBaseline = {};
  const clean = completers.filter((s) => !flagged.has(s) && !exclusionFor(s));
  for (const arm of new Set(clean.map((s) => arms.get(s)).filter((a): a is string => !!a))) {
    const ids = clean.filter((s) => arms.get(s) === arm);
    const mins = ids.map((s) => minutesOf(bySubject.get(s) ?? []));
    const gains = ids.map(gainOf).filter((g): g is number => g != null);
    const med = (k: keyof AiMinutes) => median(mins.map((m) => m[k]).filter((v): v is number => v != null));
    baseline[arm] = {
      pretest: med("pretest"),
      instruction: med("instruction"),
      posttest: med("posttest"),
      total: med("total"),
      n: mins.length,
      gain: gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : null,
      scored: gains.length,
    };
  }

  return { rows, baseline };
}
