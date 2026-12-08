import type { LogDoc } from "./report";
import {
  AI_CHECK_ITEM,
  CEILING_Q5_CORRECT,
  type CeilingCheck,
  SKILL_CHECK_ANSWERS,
} from "@/lib/surveys/eligibility";
import { parseTyping, TYPING_SUFFIX } from "@/lib/surveys/types";

/**
 * Who was screened out, and why — over EVERY participant, not just completers.
 *
 * Reasons come from the screening_completed event (failed_items / reasons, as
 * evaluateEligibility decided them at the time), so a later change to the rules
 * never rewrites why someone was turned away.
 *
 * Also who was stopped after the screener (`stop`): at the pre-test gate (AI
 * use, minimal effort, already knowing the material — the `pretest_gate`
 * event) or for leaving the study and coming back (`sitting_broken`). Again
 * from what was logged at the time.
 */

export type ScreenGroup = "high" | "low" | "ai";

/** Each failed screening item, as a reason category. */
export const SCREEN_REASONS: Record<string, { label: string; group: ScreenGroup }> = {
  // Current ceiling rule: over the ceiling AND Q5 already fully correct.
  [CEILING_Q5_CORRECT]: {
    label: "Too advanced: Calculus II+ / 3+ courses and Q5 already fully correct",
    group: "high",
  },
  // Earlier rule (self-report alone screened out); kept for older runs.
  "highest-math": { label: "Too advanced (old rule): highest math is Calculus II or beyond", group: "high" },
  "calculus-courses": { label: "Too advanced (old rule): 3 or more calculus courses", group: "high" },
  algebra_check: { label: "Algebra check wrong", group: "low" },
  power_rule_check: { label: "Power-rule check wrong", group: "low" },
  // Screening Q5 (item q1a): the worked optimization problem — the Q1a of the
  // participant's pre-test version.
  [AI_CHECK_ITEM]: {
    label: "Screening Q5 (worked problem): left blank, pasted, not typed, or AI-style wording",
    group: "ai",
  },
};

export const SCREEN_GROUP_LABELS: Record<ScreenGroup, string> = {
  high: "Above the ceiling",
  low: "Below the floor",
  ai: "Possible AI use",
};

/** Why someone was stopped after the screener. */
export type StopKind = "ai-use" | "low-effort" | "too-advanced" | "left-and-returned";

export const STOP_LABELS: Record<StopKind, string> = {
  "ai-use": "Possible AI use",
  "low-effort": "Minimal effort",
  "too-advanced": "Already knew the material",
  "left-and-returned": "Left the study",
};

/** One answer box the pre-test gate flagged for AI use. */
export type StopField = {
  qid: string;
  /** Characters pasted from outside the page (0 for older records). */
  outsidePastedChars: number;
  /** Everything pasted or dropped in. */
  insertedChars: number;
  untypedChars: number;
};

export type Stop = {
  /** When it happened. */
  at: string;
  /** One or more (e.g. AI use and minimal effort together). */
  kinds: StopKind[];
  /** The logged reason text. */
  reasons: string[];
  /** Pre-test gate details (null for a sitting break). */
  aiFields: StopField[];
  minutes: number | null;
  writtenAvgChars: number | null;
  scorePoints: number | null;
  scoreMax: number | null;
  /** Sitting breaks: how it was noticed (new tab / another browser). */
  detected: string | null;
  /**
   * Gate stops: the furthest step reached. Sitting breaks: the part of the
   * study they left during ("the pre-test", "instruction", …).
   */
  stage: string;
};

export type ScreeningPerson = {
  subjectId: string;
  /** When screening was submitted (latest attempt), or first seen if never. */
  at: string;
  outcome: "eligible" | "screened-out" | "not-finished";
  /** Screening submissions; more than one means the participant retried. */
  attempts: number;
  /** Failed item ids (keys of SCREEN_REASONS) and the logged reason text. */
  failedItems: string[];
  reasons: string[];
  groups: ScreenGroup[];
  highestMath: string;
  calculusCourses: string;
  algebraCorrect: boolean | null;
  powerRuleCorrect: boolean | null;
  /** Screening Q5 (the pre-test version's Q1a). */
  q5Chars: number;
  q5PastedChars: number;
  /** Keys pressed while answering Q5. */
  q5Keystrokes: number;
  /**
   * The exact Q5 AI-use flags, as logged at the time (e.g. "134 characters
   * pasted from outside the page", "AI-style formatting (LaTeX)").
   */
  q5AiFlags: string[];
  /** Stopped after the screener (pre-test gate or leaving the sitting), or null. */
  stop: Stop | null;
  q5Text: string;
  /**
   * The instruction arm, once assigned. Arms are assigned when instruction
   * starts (after the pre-test), so anyone who stopped earlier has none.
   */
  arm: string | null;
  /** Ceiling self-reports chosen (Calc II+ / 3+ courses), if any. */
  ceilingHits: string[];
  /** The Q5 grade that decided someone over the ceiling (null if not needed). */
  ceilingCheck: CeilingCheck | null;
  pretestForm: string | null;
  /** The furthest step reached in the whole flow. */
  furthest: string;
};

export type ScreeningOutcomes = {
  started: number;
  finished: number;
  /** Passed the screener (including anyone stopped later; see `stopped`). */
  eligible: number;
  /** Eligible, then stopped at the pre-test or for leaving and coming back. */
  stopped: number;
  byStop: { kind: StopKind; label: string; n: number }[];
  screenedOut: number;
  notFinished: number;
  /** Screened-out people per reason (one person can have several). */
  byReason: { item: string; label: string; group: ScreenGroup; n: number }[];
  /** Screened-out people per group (one person can be in several). */
  byGroup: { group: ScreenGroup; label: string; n: number }[];
  people: ScreeningPerson[];
};

const FURTHEST: [string, (l: LogDoc[]) => boolean][] = [
  ["Post-survey done", (l) => l.some((d) => d.event === "survey_completed" && d.scenario_id === "post")],
  ["Post-test done", (l) => l.some((d) => d.event === "test_completed" && d.scenario_id === "posttest")],
  ["Instruction started", (l) => l.some((d) => d.event === "condition_assigned")],
  ["Pre-test done", (l) => l.some((d) => d.event === "test_completed" && d.scenario_id === "pretest")],
  ["Pre-survey done", (l) => l.some((d) => d.event === "survey_completed" && d.scenario_id === "pre")],
  ["Consented", (l) => l.some((d) => d.event === "consent_given")],
  ["Finished screening", (l) => l.some((d) => d.event === "screening_completed")],
  ["Opened screening", () => true],
];

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** "q1a: 134 characters pasted from outside the page; LaTeX (possible AI use)" → its flags. */
function q5Flags(reasons: string[]): string[] {
  const line = reasons.find((r) => r.startsWith(`${AI_CHECK_ITEM}:`) && r.includes("possible AI use"));
  if (!line) return [];
  return line
    .slice(AI_CHECK_ITEM.length + 1)
    .replace(/\s*\(possible AI use\)\s*$/, "")
    .split(";")
    .map((f) => f.trim())
    .filter(Boolean);
}

/** The latest stop after the screener, from the logged events. */
function stopOf(sorted: LogDoc[]): Stop | null {
  const event = [...sorted]
    .reverse()
    .find(
      (d) =>
        (d.event === "pretest_gate" && d.data?.passed === false) || d.event === "sitting_broken"
    );
  if (!event) return null;
  const data = (event.data ?? {}) as Record<string, unknown>;
  const reasons = Array.isArray(data.reasons) ? data.reasons.map(String) : [];
  const before = sorted.filter((d) => (d.timestamp ?? "") < (event.timestamp ?? ""));
  const stage = FURTHEST.find(([, reached]) => reached(before))![0];

  if (event.event === "sitting_broken") {
    const has = (e: string, scenario?: string) =>
      before.some((d) => d.event === e && (scenario === undefined || d.scenario_id === scenario));
    const leftDuring = has("test_completed", "posttest")
      ? "the post-survey"
      : has("test_started", "posttest")
        ? "the post-test"
        : has("condition_assigned")
          ? "instruction"
          : has("test_completed", "pretest")
            ? "the step after the pre-test"
            : "the pre-test";
    return {
      at: event.timestamp ?? "",
      kinds: ["left-and-returned"],
      reasons,
      aiFields: [],
      minutes: null,
      writtenAvgChars: null,
      scorePoints: null,
      scoreMax: null,
      detected: str(data.detected) || null,
      stage: leftDuring,
    };
  }

  const kinds: StopKind[] = [];
  if (data.ai_use === true) kinds.push("ai-use");
  if (data.low_effort === true) kinds.push("low-effort");
  if (data.too_advanced === true) kinds.push("too-advanced");
  const aiFields = (Array.isArray(data.ai_fields) ? data.ai_fields : []).map((f) => {
    const x = (f ?? {}) as Record<string, unknown>;
    return {
      qid: str(x.qid),
      outsidePastedChars: num(x.outsidePastedChars) ?? 0,
      insertedChars: num(x.insertedChars) ?? 0,
      untypedChars: num(x.untypedChars) ?? 0,
    };
  });
  return {
    at: event.timestamp ?? "",
    kinds,
    reasons,
    aiFields,
    minutes: num(data.minutes),
    writtenAvgChars: num(data.written_avg_chars),
    scorePoints: num(data.score_points),
    scoreMax: num(data.score_max),
    detected: null,
    stage,
  };
}

export function buildScreeningOutcomes(docs: LogDoc[]): ScreeningOutcomes {
  const bySubject = new Map<string, LogDoc[]>();
  for (const d of docs) {
    if (!d.subject_id) continue;
    bySubject.set(d.subject_id, [...(bySubject.get(d.subject_id) ?? []), d]);
  }

  const people: ScreeningPerson[] = [...bySubject.entries()].map(([subjectId, list]) => {
    const sorted = [...list].sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? ""));
    const attempts = sorted.filter((d) => d.event === "screening_completed");
    const last = attempts[attempts.length - 1];
    const data = (last?.data ?? {}) as Record<string, unknown>;
    const answers = (data.answers && typeof data.answers === "object"
      ? data.answers
      : {}) as Record<string, unknown>;

    const failedItems = Array.isArray(data.failed_items) ? data.failed_items.map(String) : [];
    const reasons = Array.isArray(data.reasons) ? data.reasons.map(String) : [];
    const groups = [
      ...new Set(failedItems.map((i) => SCREEN_REASONS[i]?.group).filter(Boolean)),
    ] as ScreenGroup[];

    const check = (item: string) => {
      const raw = str(answers[item]).trim();
      return raw ? raw === SKILL_CHECK_ANSWERS[item] : null;
    };
    const typing = parseTyping(str(answers[`${AI_CHECK_ITEM}${TYPING_SUFFIX}`]) || undefined);
    const q5Text = str(answers[AI_CHECK_ITEM]);
    const form =
      sorted.find((d) => d.event === "form_assigned")?.data?.pretest_form ?? data.pretest_form;

    return {
      subjectId,
      at: last?.timestamp ?? sorted[0]?.timestamp ?? "",
      outcome: !last ? "not-finished" : data.eligible === true ? "eligible" : "screened-out",
      attempts: attempts.length,
      failedItems,
      reasons,
      groups,
      highestMath: str(answers["highest-math"]),
      calculusCourses: str(answers["calculus-courses"]),
      algebraCorrect: check("algebra_check"),
      powerRuleCorrect: check("power_rule_check"),
      q5Chars: q5Text.length,
      q5PastedChars: typing.pastedChars + typing.droppedChars,
      q5Keystrokes: typing.keystrokes,
      q5AiFlags: q5Flags(reasons),
      // Only someone who passed the screener can be stopped later.
      stop: data.eligible === true ? stopOf(sorted) : null,
      q5Text: q5Text.slice(0, 1500),
      pretestForm: typeof form === "string" ? form : null,
      ceilingHits: Array.isArray(data.ceiling_hits) ? data.ceiling_hits.map(String) : [],
      ceilingCheck:
        data.ceiling_check && typeof data.ceiling_check === "object"
          ? (data.ceiling_check as CeilingCheck)
          : null,
      arm: (() => {
        const c = [...sorted].reverse().find((d) => d.event === "condition_assigned")?.data
          ?.condition;
        return typeof c === "string" ? c : null;
      })(),
      furthest: FURTHEST.find(([, reached]) => reached(sorted))![0],
    };
  });

  people.sort((a, b) => a.at.localeCompare(b.at));
  const out = people.filter((p) => p.outcome === "screened-out");

  const stopped = people.filter((p) => p.stop);
  return {
    started: people.length,
    finished: people.filter((p) => p.outcome !== "not-finished").length,
    eligible: people.filter((p) => p.outcome === "eligible").length,
    stopped: stopped.length,
    byStop: (Object.keys(STOP_LABELS) as StopKind[]).map((kind) => ({
      kind,
      label: STOP_LABELS[kind],
      n: stopped.filter((p) => p.stop!.kinds.includes(kind)).length,
    })),
    screenedOut: out.length,
    notFinished: people.filter((p) => p.outcome === "not-finished").length,
    byReason: Object.entries(SCREEN_REASONS).map(([item, { label, group }]) => ({
      item,
      label,
      group,
      n: out.filter((p) => p.failedItems.includes(item)).length,
    })),
    byGroup: (Object.keys(SCREEN_GROUP_LABELS) as ScreenGroup[]).map((group) => ({
      group,
      label: SCREEN_GROUP_LABELS[group],
      n: out.filter((p) => p.groups.includes(group)).length,
    })),
    people,
  };
}
