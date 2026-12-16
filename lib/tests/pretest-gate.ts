import type { FieldTyping } from "@/lib/keystroke-store";
import { getSubjectId, isGenerated, UNKNOWN_SUBJECT_ID } from "@/lib/subject";
import { logEvent } from "@/lib/logger";
import {
  holdsSitting,
  localSittingStart,
  sittingBroken,
  sittingFinishedLocally,
  type ServerSitting,
} from "@/lib/sitting";
import { UNTYPED_TOLERANCE_CHARS } from "@/lib/page-clipboard";
import { LEGACY_PASTE_CHARS, aiWordingMarkers } from "@/lib/surveys/eligibility";
import type { TestAnswers } from "./types";

/**
 * The pre-test gate: at "Finish test" on the pre-test, a participant who used
 * AI, or who put in minimal effort, ends the study there. They go to the
 * pre-test screen-out page (/study-ended, screen-out code) instead of the instruction.
 *
 * Decided with the research team (2026-11-30; paste rule changed 2026-12-04):
 *
 *  - AI use, in any single pre-test answer box (the same rule as the
 *    screener's AI check):
 *      · a paste or drop of more than 3 characters from OUTSIDE the page, even
 *        if deleted afterwards. Text copied from the page itself (the problem
 *        statement, their own answers) is fine — see lib/page-clipboard; or
 *      · more than 3 characters beyond those typed, entered on the keypad,
 *        pasted or dropped (text that arrived some other way: autofill, an
 *        extension). Phone keyboards and autocorrect count as typed.
 *    Counts saved before the change (no outside-paste count) keep the old
 *    20-character rule.
 *      · or wording a participant does not type by hand (added 2026-12-15, the
 *        screener's detector): LaTeX, markdown, chatbot phrasing in any
 *        written answer.
 *  - Minimal effort: low effort on its own is fine. Only the combination ends
 *    the study: the whole pre-test took under 5 minutes AND the three written
 *    explanations (Q2.1's explanation, Q2.2, Q3.2) average under 30
 *    characters. Multiple-choice, numeric and matching answers never count.
 *
 * Calibrated on the pilot: the minimal-effort run took 0.9 minutes with
 * explanations averaging 18 characters; the AI run pasted 122 characters into
 * the pre-test; no honest run came near either.
 */

export const EFFORT_MAX_MINUTES = 5;
export const EFFORT_MIN_AVG_CHARS = 30;

/** The written explanations the effort rule reads (same item ids in both versions). */
export const WRITTEN_ANSWERS: { itemId: string; field: "explanation" | "text"; label: string }[] = [
  { itemId: "2.1", field: "explanation", label: "Q2.1 explanation" },
  { itemId: "2.2", field: "text", label: "Q2.2" },
  { itemId: "3.2", field: "text", label: "Q3.2" },
];

export type GateFieldFlag = {
  qid: string;
  /** Everything pasted or dropped in, from the page or not. */
  insertedChars: number;
  /** Pastes/drops of more than 3 characters from outside the page, and their length. */
  outsidePastes: number;
  outsidePastedChars: number;
  untypedChars: number;
};

/** A written answer whose wording looks AI-produced (LaTeX, markdown, chatbot phrasing). */
export type GateWordingFlag = { qid: string; markers: string[] };

export type PretestGateResult = {
  pass: boolean;
  aiUse: boolean;
  aiWording: GateWordingFlag[];
  lowEffort: boolean;
  reasons: string[];
  minutes: number | null;
  writtenAvgChars: number;
  aiFields: GateFieldFlag[];
};

/** One answer box's AI-use flag, or null if it is clean. */
export function fieldFlag(qid: string, t: FieldTyping): { field: GateFieldFlag; reason: string } | null {
  const insertedChars = t.pastedChars + t.droppedChars;
  const typed = Math.max(t.keypresses, t.typedChars ?? 0);
  const untypedChars = Math.max(0, t.chars - (typed + t.keypadChars + insertedChars));
  const legacy = t.outsidePastes === undefined;
  const outsidePastes = legacy
    ? Number(insertedChars >= LEGACY_PASTE_CHARS)
    : t.outsidePastes ?? 0;
  const outsidePastedChars = legacy ? (outsidePastes ? insertedChars : 0) : t.outsidePastedChars ?? 0;
  const untypedLimit = legacy ? LEGACY_PASTE_CHARS - 1 : UNTYPED_TOLERANCE_CHARS;

  const field = { qid, insertedChars, outsidePastes, outsidePastedChars, untypedChars };
  if (outsidePastes > 0) {
    return {
      field,
      reason: legacy
        ? `${qid}: ${insertedChars} characters pasted or dropped in`
        : `${qid}: ${outsidePastedChars} characters pasted from outside the page`,
    };
  }
  if (untypedChars > untypedLimit) {
    return { field, reason: `${qid}: ${untypedChars} more characters than were typed` };
  }
  return null;
}

export function evaluatePretestGate({
  answers,
  fields,
  minutes,
}: {
  answers: TestAnswers;
  /** Typing counts per answer box (data-qid), from lib/keystroke-store. */
  fields: Record<string, FieldTyping>;
  /** Minutes from "Start the test" to "Finish test"; null if unknown. */
  minutes: number | null;
}): PretestGateResult {
  const reasons: string[] = [];

  const aiFields: GateFieldFlag[] = [];
  for (const [qid, t] of Object.entries(fields)) {
    const flag = fieldFlag(qid, t);
    if (flag) {
      aiFields.push(flag.field);
      reasons.push(flag.reason);
    }
  }

  const aiWording: GateWordingFlag[] = [];
  for (const [itemId, answer] of Object.entries(answers)) {
    for (const field of ["text", "explanation"] as const) {
      const value = answer?.[field];
      if (typeof value !== "string" || !value.trim()) continue;
      const markers = aiWordingMarkers(value);
      if (markers.length === 0) continue;
      const qid = field === "text" ? `Q${itemId}` : `Q${itemId} explanation`;
      aiWording.push({ qid, markers });
      reasons.push(`${qid}: AI-style wording (${markers.join(", ")})`);
    }
  }

  const lengths = WRITTEN_ANSWERS.map(({ itemId, field }) => (answers[itemId]?.[field] ?? "").trim().length);
  const writtenAvgChars = lengths.reduce((s, n) => s + n, 0) / lengths.length;
  // Both conditions are needed; with no start time there is no evidence of speed.
  const lowEffort = minutes != null && minutes < EFFORT_MAX_MINUTES && writtenAvgChars < EFFORT_MIN_AVG_CHARS;
  if (lowEffort) {
    reasons.push(
      `minimal effort: ${minutes!.toFixed(1)} minutes, written explanations averaging ${writtenAvgChars.toFixed(0)} characters`
    );
  }

  const aiUse = aiFields.length > 0 || aiWording.length > 0;
  return { pass: !aiUse && !lowEffort, aiUse, aiWording, lowEffort, reasons, minutes, writtenAvgChars, aiFields };
}

/**
 * The score check (added 2026-12-04): someone who already scores 90% or more
 * on the questions asked in the pre-test ends the study too; they already know
 * the material. Screening Q5 (the version's Q1a) is not counted: it already
 * screened at the screener. Run only when the AI-use and
 * effort checks passed. Graded by /api/pretest-score; if grading fails (after
 * one retry) the participant is let through, like the screener's ceiling check.
 */
export const PRETEST_CEILING_PCT = 0.9;

export type PretestScore =
  | { status: "graded"; points: number; maxPoints: number; attempts: number }
  | { status: "error"; error: string };

export type PretestGateOutcome = PretestGateResult & {
  tooAdvanced: boolean;
  score: PretestScore | null;
};

export function applyScoreCeiling(gate: PretestGateResult, score: PretestScore | null): PretestGateOutcome {
  const tooAdvanced =
    gate.pass &&
    score?.status === "graded" &&
    score.maxPoints > 0 &&
    score.points / score.maxPoints >= PRETEST_CEILING_PCT;
  if (!tooAdvanced) return { ...gate, tooAdvanced: false, score };
  const s = score as Extract<PretestScore, { status: "graded" }>;
  return {
    ...gate,
    pass: false,
    tooAdvanced: true,
    score,
    reasons: [
      ...gate.reasons,
      `already knows the material: ${s.points}/${s.maxPoints} (${Math.round((s.points / s.maxPoints) * 100)}%) on the pre-test`,
    ],
  };
}

/** Client-side wait before giving up; just over the route's two attempts. */
const SCORE_CLIENT_TIMEOUT_MS = 58_000;

/** Asks /api/pretest-score for the grade; any failure is an "error" score. */
export async function fetchPretestScore(body: {
  form: string;
  items: string[];
  answers: TestAnswers;
}): Promise<PretestScore> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCORE_CLIENT_TIMEOUT_MS);
  try {
    const res = await fetch("/api/pretest-score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return { status: "error", error: `HTTP ${res.status}` };
    return (await res.json()) as PretestScore;
  } catch (err) {
    return { status: "error", error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Remembering a stopped participant, so a reload or the back button cannot
 * take them on into the study. Kept in localStorage (it outlives the tab, like
 * the screening outcome) and keyed by participant, so a teammate's next test
 * ID on the same machine starts fresh. Browser-scoped: the same limitation as
 * the screening outcome (see lib/surveys/eligibility.ts).
 */
const stopKey = () => `pretestGate:stopped:${getSubjectId()}`;

export function recordPretestStop(): void {
  if (typeof window === "undefined" || getSubjectId() === UNKNOWN_SUBJECT_ID) return;
  try {
    localStorage.setItem(stopKey(), "true");
  } catch {
    /* storage unavailable */
  }
}

export function isStoppedAfterPretest(): boolean {
  if (typeof window === "undefined" || getSubjectId() === UNKNOWN_SUBJECT_ID) return false;
  try {
    return localStorage.getItem(stopKey()) === "true";
  } catch {
    return false;
  }
}

/** The server's records: the stop, and the sitting. Null if they couldn't be checked. */
async function serverState(subject: string): Promise<{ stopped: boolean; sitting: ServerSitting } | null> {
  try {
    const res = await fetch(`/api/pretest-gate?subject=${encodeURIComponent(subject)}`, { cache: "no-store" });
    if (!res.ok) return null;
    const { stopped, sitting } = (await res.json()) as { stopped?: boolean; sitting?: ServerSitting };
    return { stopped: stopped === true, sitting: sitting === "open" || sitting === "done" ? sitting : "none" };
  } catch {
    return null;
  }
}

const serverStop = async (subject: string): Promise<boolean | null> =>
  (await serverState(subject))?.stopped ?? null;

/**
 * Ends the study for someone who left their sitting and came back (lib/sitting):
 * the same stop as the gate's, so every later check keeps them out, and an
 * event /api/log turns into the server's stop record.
 */
function breakSitting(detected: "new tab" | "another browser"): void {
  recordPretestStop();
  void logEvent("sitting_broken", "study", {
    detected,
    started_at: localSittingStart(),
    reasons: [`left the study and came back (${detected}); it must be done in one sitting`],
  });
}

/**
 * Whether this participant was stopped, in this browser or any other: the
 * local flag first (free), then the server's record (one read). A server hit
 * is remembered locally, so later pages don't ask again. If the check cannot
 * be made (offline, server error), the participant is let through: an honest
 * participant is never blocked by a network problem (decided 2026-11-30).
 */
export async function checkPretestStop(): Promise<boolean> {
  if (isStoppedAfterPretest()) return true;
  const subject = getSubjectId();
  if (typeof window === "undefined" || subject === UNKNOWN_SUBJECT_ID) return false;
  const stopped = await serverStop(subject);
  if (stopped) recordPretestStop();
  return stopped === true;
}

const checkedKey = (subject: string) => `pretestGate:checked:${subject}`;

/**
 * The on-arrival check, run by the route guard on every page: someone the
 * gate stopped is sent to the screen-out page as soon as they arrive, before
 * screening, consent or the pre-survey. Asks the server once per browser tab
 * per participant (a clear answer is remembered in sessionStorage), so it
 * costs one read per visit. Skipped for auto-generated IDs: only a real
 * Prolific or ?pid= ID can have a stop record.
 *
 * The pre-test and /scenarios still run checkPretestStop() themselves, as a
 * second line of defence.
 */
export async function checkPretestStopOnArrival(): Promise<boolean> {
  if (isStoppedAfterPretest()) return true;
  if (typeof window === "undefined") return false;
  const subject = getSubjectId();
  if (subject === UNKNOWN_SUBJECT_ID) return false;

  // One sitting, this browser (free): a sitting started here, in another tab.
  const here = sittingBroken({
    holds: holdsSitting(),
    startedHere: Boolean(localSittingStart()),
    finishedHere: sittingFinishedLocally(),
    server: null,
  });
  if (here) {
    breakSitting(here);
    return true;
  }

  if (isGenerated(subject)) return false;
  try {
    if (sessionStorage.getItem(checkedKey(subject)) === "clear") return false;
  } catch {
    /* no storage: ask the server */
  }
  const state = await serverState(subject);
  if (state?.stopped) {
    recordPretestStop();
    return true;
  }
  // One sitting, any browser: a sitting is open on the server, not held here.
  const elsewhere = state
    ? sittingBroken({
        holds: holdsSitting(),
        startedHere: false,
        finishedHere: sittingFinishedLocally(),
        server: state.sitting,
      })
    : null;
  if (elsewhere) {
    breakSitting(elsewhere);
    return true;
  }
  if (state) {
    try {
      sessionStorage.setItem(checkedKey(subject), "clear");
    } catch {
      /* ignore */
    }
  }
  return false;
}
