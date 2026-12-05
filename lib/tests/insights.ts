import { getFormTest, getPhaseTest, getTest } from "./definitions";
import { fullFlowSubjects } from "./export";
import { findItem, formatAnswer } from "./format";
import type { GradedSubmission, LogDoc } from "./report";
import type { FormId, TestId } from "./types";

/**
 * Interpretation on top of the raw results: where time goes, which items are
 * missed, and which of the study's three assessment goals moved.
 *
 * Everything here is descriptive. With a pilot-sized sample these are
 * observations to look into, not findings — which is why every figure is
 * reported alongside the number of participants it came from.
 */

export type Goal = "procedural" | "communication" | "collaboration";

export const GOAL_LABELS: Record<Goal, string> = {
  procedural: "Procedural computation",
  communication: "Model communication & evaluation",
  collaboration: "Human–AI collaboration",
};

export const GOAL_DESCRIPTIONS: Record<Goal, string> = {
  procedural: "What conventional instruction already focuses on.",
  communication: "The higher-order skills this system is designed to train.",
  collaboration: "Real-world problem solving alongside an AI.",
};

/**
 * Item-to-goal mapping, taken verbatim from the post-test answer key:
 * "Q1 targets procedural optimization; Q2.1-Q2.4 target model construction,
 * mathematical communication, and evaluation; Q3.1-Q3.2 target real-world
 * human-AI collaboration."
 */
export function goalForItem(itemId: string): Goal {
  // Question 1 — Q1a and the short items Q1b–Q1f — is procedural.
  if (/^1[a-z]?$/.test(itemId)) return "procedural";
  if (itemId.startsWith("3.")) return "collaboration";
  return "communication";
}

/** Friendly per-item labels, matching the pilot analysis. */
export const ITEM_LABELS: Record<string, string> = {
  "1": "Q1a optimization (show work)",
  "1b": "Q1b particle motion (short answer)",
  "1c": "Q1c profit (short answer)",
  "1d": "Q1d fencing (short answer)",
  "1e": "Q1e garden area (short answer)",
  "1f": "Q1f objective function (formula)",
  "2.1": "Q2.1 revenue model (choice + explanation)",
  "2.2": "Q2.2 explain concept (show work)",
  "2.3": "Q2.3 matching",
  "2.4": "Q2.4 interpret domain (MC)",
  "3.1": "Q3.1 question the AI (MC)",
  "3.2": "Q3.2 rebut the AI (show work)",
};

export function labelForItem(itemId: string): string {
  return ITEM_LABELS[itemId] ?? `Q${itemId}`;
}

/** How often each rubric criterion was met — why an open item is missed. */
export type CriterionStat = {
  id: string;
  metRate: number;
  notMet: number;
  unverifiable: number;
  n: number;
};

/** Which option people actually chose on a closed-form item. */
export type ChoiceStat = {
  choiceId: string;
  label: string;
  count: number;
  correct: boolean;
};

export type ItemResponse = {
  subjectId: string;
  testId: TestId;
  points: number | null;
  maxPoints: number;
  answer: string;
  /** Seconds this participant spent on this item, or null if not measurable. */
  seconds: number | null;
  verdicts: { id: string; verdict: string; comment: string }[];
};

export type ItemDetail = {
  /** Question wording, keyed "Version A" / "Version B". */
  prompts: Record<string, string>;
  criteria: CriterionStat[];
  choices: ChoiceStat[];
  responses: ItemResponse[];
};

export type ItemStat = {
  itemId: string;
  label: string;
  goal: Goal;
  /** Count of submissions at each point value, 0..maxPoints (pooled pre+post). */
  dist: { points: number; count: number }[];
  minSeconds: number | null;
  maxSeconds: number | null;
  /** Mean proportion of available points, 0–1. */
  accuracy: number;
  meanPoints: number;
  maxPoints: number;
  /** How many graded submissions this is averaged over. */
  n: number;
  /** Per-test accuracy (proportion of marks), split pre vs post. */
  preAccuracy: number | null;
  postAccuracy: number | null;
  preN: number;
  postN: number;
  /** Median seconds spent, or null when it could not be measured. */
  medianSeconds: number | null;
  timedN: number;
  /**
   * Discrimination: mean TEST TOTAL of those who got the item (≥ half its marks)
   * minus those who did not, pooled across pre and post. A bigger positive gap =
   * the item separates stronger from weaker participants. null if not computable.
   */
  discriminationGap: number | null;
  discMeanGot: number | null;
  discMeanNot: number | null;
  discNGot: number;
  discNNot: number;
  /** Everything needed to answer "why is this one missed?" */
  detail: ItemDetail;
};

export type GoalStat = {
  goal: Goal;
  preAccuracy: number | null;
  postAccuracy: number | null;
  /** Percentage points, post minus pre. */
  gain: number | null;
  maxPoints: number;
  pairedN: number;
};

export type Insights = {
  /** Each completer's Question 1 page time (its parts have no time of their own). */
  sharedPage: PageTime[];
  participants: number;
  pairedParticipants: number;
  items: ItemStat[];
  slowest: ItemStat[];
  hardest: ItemStat[];
  goals: GoalStat[];
  /** Overall test-total distribution across completers, bucketed into bands. */
  totalMax: number;
  scorePre: { label: string; count: number }[];
  scorePost: { label: string; count: number }[];
  /** True when the sample is too small to read anything into. */
  underpowered: boolean;
};

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Time spent per test question.
 *
 * Each `test_item_answered` carries its page's exact time (`page_seconds`,
 * since the counterbalanced design): a single-question page's time is that
 * question's time. Question 1's parts share one page and are logged together
 * at "Next", so there is no per-part time — the page is timed as a whole, as
 * "Q1 · all parts" (SHARED_PAGE_ITEMS; decided 2026-12-04).
 *
 * Older events without `page_seconds` fall back to the gap since the previous
 * logged question (or test_started). For Question 1's parts that gap is ~0 —
 * every part is logged at the same moment — so they get no time at all rather
 * than a wrong one; their page total needs test_started, which those runs
 * mostly lack.
 *
 * Times over the ceiling are dropped: a participant who walks away mid-test
 * would otherwise register as having thought about one question for an hour.
 */
const MAX_ITEM_SECONDS = 30 * 60;

/** Items shown together on one page (the shuffled Question 1 section). */
export const SHARED_PAGE_ITEMS = new Set(
  getPhaseTest("pretest", "A")
    .sections.filter((section) => section.shuffle)
    .flatMap((section) => section.items.map((item) => item.id))
);
export const SHARED_PAGE_LABEL = "Q1 · all parts (one page)";

export type PageTime = { subjectId: string; testId: TestId; seconds: number };

/**
 * Seconds per (subject, test, item), keyed `${subject}::${testId}::${itemId}`
 * (only measurable ones), plus each participant's Question 1 page time.
 */
export function testItemTimes(docs: LogDoc[]): { byKey: Map<string, number>; sharedPage: PageTime[] } {
  const byKey = new Map<string, number>();
  const sharedPage: PageTime[] = [];
  const ok = (s: number) => Number.isFinite(s) && s > 0 && s <= MAX_ITEM_SECONDS;

  const bySession = new Map<string, LogDoc[]>();
  for (const doc of docs) {
    if (doc.event !== "test_item_answered" && doc.event !== "test_started") continue;
    const key = `${doc.subject_id ?? ""}::${doc.scenario_id ?? ""}`;
    bySession.set(key, [...(bySession.get(key) ?? []), doc]);
  }

  for (const [sessionKey, list] of bySession) {
    const [subjectId, testId] = sessionKey.split("::") as [string, TestId];
    const ordered = [...list].sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? ""));
    let previous: string | null = ordered.find((d) => d.event === "test_started")?.timestamp ?? null;
    // Whether the previous log was a part of the shared page: the gap from one
    // part to the next is ~0 (logged together), never a page time.
    let previousShared = false;
    let sharedSeconds: number | null = null;

    for (const doc of ordered) {
      if (doc.event !== "test_item_answered") continue;
      const itemId = doc.data?.item_id as string | undefined;
      if (!itemId || !doc.timestamp) continue;
      const pageSeconds = typeof doc.data?.page_seconds === "number" ? doc.data.page_seconds : null;
      const shared = SHARED_PAGE_ITEMS.has(itemId);
      const gap =
        previous && !(shared && previousShared)
          ? (Date.parse(doc.timestamp) - Date.parse(previous)) / 1000
          : null;
      // Each part on the shared page logs the same page time; the gap to the
      // first of them is that page's time in older runs.
      const measured = pageSeconds ?? (gap != null && gap > 0 ? gap : null);

      if (shared) {
        if (sharedSeconds == null && measured != null && ok(measured)) sharedSeconds = measured;
      } else if (measured != null && ok(measured)) {
        byKey.set(`${sessionKey}::${itemId}`, measured);
      }
      previous = doc.timestamp;
      previousShared = shared;
    }

    if (sharedSeconds != null) sharedPage.push({ subjectId, testId, seconds: sharedSeconds });
  }

  return { byKey, sharedPage };
}

function accuracyByItem(graded: GradedSubmission[], testId?: TestId) {
  const points = new Map<string, { total: number; max: number; n: number }>();

  for (const { submission, result } of graded) {
    if (testId && submission.testId !== testId) continue;
    if (!result.complete) continue; // partial grades would understate accuracy

    for (const item of result.items) {
      if (item.points === null) continue;
      const entry = points.get(item.itemId) ?? { total: 0, max: 0, n: 0 };
      entry.total += item.points;
      entry.max += item.maxPoints;
      entry.n += 1;
      points.set(item.itemId, entry);
    }
  }

  return points;
}

/** Per-item point values across graded submissions, with the item's max. */
function pointValuesByItem(graded: GradedSubmission[]) {
  const out = new Map<string, { values: number[]; max: number }>();
  for (const { result } of graded) {
    if (!result.complete) continue;
    for (const item of result.items) {
      if (item.points === null) continue;
      const e = out.get(item.itemId) ?? { values: [], max: item.maxPoints };
      e.values.push(item.points);
      e.max = Math.max(e.max, item.maxPoints);
      out.set(item.itemId, e);
    }
  }
  return out;
}

/**
 * Everything behind a single item: what was asked, how each criterion fared,
 * which options people picked, and every individual answer.
 *
 * The criterion breakdown is the point of this — an aggregate says Q2.2 is
 * missed, but only the per-criterion rates say *which part* people fail.
 */
/**
 * Generous enough not to truncate a real answer, but bounded: the detail for
 * every item ships with the summary, so payload grows with participants times
 * items times tests.
 */
const MAX_ANSWER_CHARS = 2000;

function buildItemDetail(
  itemId: string,
  graded: GradedSubmission[],
  secondsByKey: Map<string, number>
): ItemDetail {
  // Wording per version: pre and post are counterbalanced, so the version —
  // not the phase — determines the wording.
  const prompts: Record<string, string> = {};
  for (const form of ["A", "B"] as FormId[]) {
    const found = findItem(getFormTest(form), itemId);
    if (found) prompts[`Version ${form}`] = found.item.prompt;
  }

  const criterionTally = new Map<
    string,
    { met: number; notMet: number; unverifiable: number }
  >();
  const choiceTally = new Map<string, { count: number; correct: boolean }>();
  const responses: ItemResponse[] = [];

  for (const { submission, result } of graded) {
    const scored = result.items.find((i) => i.itemId === itemId);
    if (!scored) continue;

    const open = result.openItems.find((i) => i.itemId === itemId);
    for (const criterion of open?.criteria ?? []) {
      const entry =
        criterionTally.get(criterion.id) ?? { met: 0, notMet: 0, unverifiable: 0 };
      if (criterion.verdict === "met") entry.met += 1;
      else if (criterion.verdict === "not_met") entry.notMet += 1;
      else entry.unverifiable += 1;
      criterionTally.set(criterion.id, entry);
    }

    if (scored.kind === "choice" && scored.given) {
      const entry = choiceTally.get(scored.given) ?? {
        count: 0,
        correct: scored.given === scored.expected,
      };
      entry.count += 1;
      choiceTally.set(scored.given, entry);
    }

    const test = submission.form
      ? getFormTest(submission.form)
      : getTest(submission.testId);
    const found = test ? findItem(test, itemId) : null;

    responses.push({
      subjectId: submission.subjectId,
      testId: submission.testId,
      points: scored.points,
      maxPoints: scored.maxPoints,
      answer: (found
        ? formatAnswer(found.item, submission.answers[itemId])
        : JSON.stringify(submission.answers[itemId] ?? null)
      ).slice(0, MAX_ANSWER_CHARS),
      seconds:
        secondsByKey.get(
          `${submission.subjectId}::${submission.testId}::${itemId}`
        ) ?? null,
      verdicts:
        open?.criteria.map((c) => ({
          id: c.id,
          verdict: c.verdict,
          comment: c.comment,
        })) ?? [],
    });
  }

  const criteria: CriterionStat[] = [...criterionTally.entries()].map(
    ([id, t]) => {
      const n = t.met + t.notMet + t.unverifiable;
      return {
        id,
        metRate: n > 0 ? t.met / n : 0,
        notMet: t.notMet,
        unverifiable: t.unverifiable,
        n,
      };
    }
  );

  const choices: ChoiceStat[] = [...choiceTally.entries()]
    .map(([choiceId, t]) => {
      // Show the option text rather than a bare letter.
      const found = findItem(getFormTest("A"), itemId);
      const label =
        found?.item.choices?.find((c) => c.id === choiceId)?.text ?? choiceId;
      return { choiceId, label, count: t.count, correct: t.correct };
    })
    .sort((a, b) => b.count - a.count);

  return { prompts, criteria, choices, responses };
}

/** Bucket a set of test totals into ~6 bands for a distribution chart. */
function scoreBands(
  totals: number[],
  max: number
): { label: string; count: number }[] {
  const step = Math.max(1, Math.ceil((max + 1) / 6));
  const bands: { label: string; count: number }[] = [];
  for (let lo = 0; lo <= max; lo += step) {
    const hi = Math.min(lo + step - 1, max);
    bands.push({
      label: lo === hi ? `${lo}` : `${lo}–${hi}`,
      count: totals.filter((t) => t >= lo && t <= hi).length,
    });
  }
  return bands;
}

const mean = (xs: number[]): number | null =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

/**
 * Per-item discrimination, pooled across pre and post: for each item, split the
 * graded submissions into those that got it (≥ half marks) and those that did
 * not, and compare the mean TEST TOTAL of each group.
 */
function discriminationByItem(graded: GradedSubmission[]) {
  const buckets = new Map<string, { got: number[]; not: number[] }>();
  for (const { result } of graded) {
    if (!result.complete) continue;
    for (const item of result.items) {
      if (item.points === null) continue;
      const b = buckets.get(item.itemId) ?? { got: [], not: [] };
      (item.points >= item.maxPoints / 2 ? b.got : b.not).push(
        result.totalPoints
      );
      buckets.set(item.itemId, b);
    }
  }
  const out = new Map<
    string,
    {
      gap: number | null;
      meanGot: number | null;
      meanNot: number | null;
      nGot: number;
      nNot: number;
    }
  >();
  for (const [id, b] of buckets) {
    const mg = mean(b.got);
    const mn = mean(b.not);
    out.set(id, {
      gap: mg != null && mn != null ? mg - mn : null,
      meanGot: mg,
      meanNot: mn,
      nGot: b.got.length,
      nNot: b.not.length,
    });
  }
  return out;
}

export function buildInsights(
  docs: LogDoc[],
  gradedAll: GradedSubmission[]
): Insights {
  // Only participants who finished EVERY step of the flow are analysed —
  // partial drop-offs would skew every item, timing, and goal stat, and this
  // also excludes instructor preview / dev runs (see fullFlowSubjects).
  const flowComplete = fullFlowSubjects(docs);
  const graded = gradedAll.filter((g) =>
    flowComplete.has(g.submission.subjectId)
  );
  const completeDocs = docs.filter(
    (d) => !!d.subject_id && flowComplete.has(d.subject_id)
  );

  const { byKey: timingByKey, sharedPage } = testItemTimes(completeDocs);
  const timing = new Map<string, number[]>();
  for (const [key, seconds] of timingByKey) {
    const itemId = key.split("::")[2];
    timing.set(itemId, [...(timing.get(itemId) ?? []), seconds]);
  }
  const overall = accuracyByItem(graded);
  const discrimination = discriminationByItem(graded);
  const pointValues = pointValuesByItem(graded);
  const pre = accuracyByItem(graded, "pretest");
  const post = accuracyByItem(graded, "posttest");

  const items: ItemStat[] = [...overall.entries()]
    .map(([itemId, { total, max, n }]) => {
      const seconds = timing.get(itemId) ?? [];
      const disc = discrimination.get(itemId);
      const p = pre.get(itemId);
      const q = post.get(itemId);
      const pv = pointValues.get(itemId);
      const itemMax = pv?.max ?? 0;
      const dist = Array.from({ length: itemMax + 1 }, (_, points) => ({
        points,
        count: (pv?.values ?? []).filter((v) => v === points).length,
      }));
      return {
        itemId,
        label: labelForItem(itemId),
        goal: goalForItem(itemId),
        dist,
        minSeconds: seconds.length ? Math.min(...seconds) : null,
        maxSeconds: seconds.length ? Math.max(...seconds) : null,
        accuracy: max > 0 ? total / max : 0,
        meanPoints: n > 0 ? total / n : 0,
        maxPoints: n > 0 ? max / n : 0,
        n,
        preAccuracy: p && p.max > 0 ? p.total / p.max : null,
        postAccuracy: q && q.max > 0 ? q.total / q.max : null,
        preN: p?.n ?? 0,
        postN: q?.n ?? 0,
        medianSeconds: median(seconds),
        timedN: seconds.length,
        discriminationGap: disc?.gap ?? null,
        discMeanGot: disc?.meanGot ?? null,
        discMeanNot: disc?.meanNot ?? null,
        discNGot: disc?.nGot ?? 0,
        discNNot: disc?.nNot ?? 0,
        detail: buildItemDetail(itemId, graded, timingByKey),
      };
    })
    .sort((a, b) => a.itemId.localeCompare(b.itemId, undefined, { numeric: true }));

  const subjects = new Map<string, Set<TestId>>();
  for (const { submission, result } of graded) {
    if (!result.complete) continue;
    const seen = subjects.get(submission.subjectId) ?? new Set<TestId>();
    seen.add(submission.testId);
    subjects.set(submission.subjectId, seen);
  }
  const pairedParticipants = [...subjects.values()].filter(
    (seen) => seen.has("pretest") && seen.has("posttest")
  ).length;

  const goals: GoalStat[] = (
    ["procedural", "communication", "collaboration"] as Goal[]
  ).map((goal) => {
    const sum = (source: typeof pre) => {
      let total = 0;
      let max = 0;
      for (const [itemId, entry] of source) {
        if (goalForItem(itemId) !== goal) continue;
        total += entry.total;
        max += entry.max;
      }
      return max > 0 ? { accuracy: total / max, max } : null;
    };

    const preStat = sum(pre);
    const postStat = sum(post);

    return {
      goal,
      preAccuracy: preStat?.accuracy ?? null,
      postAccuracy: postStat?.accuracy ?? null,
      gain:
        preStat && postStat
          ? (postStat.accuracy - preStat.accuracy) * 100
          : null,
      maxPoints: postStat?.max ?? preStat?.max ?? 0,
      pairedN: pairedParticipants,
    };
  });

  const timed = items.filter((i) => i.medianSeconds !== null);

  const totalMax =
    graded.find((g) => g.result.complete)?.result.totalMaxPoints ?? 22;
  const totalsFor = (testId: TestId) =>
    graded
      .filter((g) => g.submission.testId === testId && g.result.complete)
      .map((g) => g.result.totalPoints);

  return {
    sharedPage,
    participants: subjects.size,
    pairedParticipants,
    items,
    slowest: [...timed]
      .sort((a, b) => (b.medianSeconds ?? 0) - (a.medianSeconds ?? 0))
      .slice(0, 3),
    hardest: [...items].sort((a, b) => a.accuracy - b.accuracy).slice(0, 3),
    goals,
    totalMax,
    scorePre: scoreBands(totalsFor("pretest"), totalMax),
    scorePost: scoreBands(totalsFor("posttest"), totalMax),
    // Below this, per-item figures are one or two people's answers and any
    // ordering between them is noise.
    underpowered: pairedParticipants < 5,
  };
}
