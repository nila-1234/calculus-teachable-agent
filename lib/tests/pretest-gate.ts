import type { FieldTyping } from "@/lib/keystroke-store";
import { getSubjectId, isGenerated, UNKNOWN_SUBJECT_ID } from "@/lib/subject";
import { PASTE_SCREEN_OUT_CHARS } from "@/lib/surveys/eligibility";
import type { TestAnswers } from "./types";

/**
 * The pre-test gate: at "Finish test" on the pre-test, a participant who used
 * AI, or who put in minimal effort, ends the study there. They go to the
 * screen-out page (/not-eligible, screen-out code) instead of the instruction.
 *
 * Decided with the research team (2026-11-30):
 *
 *  - AI use, in any single pre-test answer box (same thresholds as the
 *    screener's AI check):
 *      · 20+ characters pasted or dropped in, even if deleted afterwards; or
 *      · 20+ characters more than were typed, entered on the keypad, pasted or
 *        dropped (text that arrived some other way: autofill, an extension).
 *  - Minimal effort: low effort on its own is fine. Only the combination ends
 *    the study: the whole pre-test took under 5 minutes AND the three written
 *    explanations (Q2.1's explanation, Q2.2, Q3.2) average under 30
 *    characters. Multiple-choice, numeric and matching answers never count.
 *
 * Calibrated on the pilot: the minimal-effort run took 0.9 minutes with
 * explanations averaging 18 characters; the AI run pasted 122 characters into
 * the pre-test; no honest run came near either.
 */

export const GATE_INSERTED_CHARS = PASTE_SCREEN_OUT_CHARS;
export const GATE_UNTYPED_CHARS = PASTE_SCREEN_OUT_CHARS;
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
  insertedChars: number;
  untypedChars: number;
};

export type PretestGateResult = {
  pass: boolean;
  aiUse: boolean;
  lowEffort: boolean;
  reasons: string[];
  minutes: number | null;
  writtenAvgChars: number;
  aiFields: GateFieldFlag[];
};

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
    const insertedChars = t.pastedChars + t.droppedChars;
    const untypedChars = t.chars - (t.keypresses + t.keypadChars + insertedChars);
    if (insertedChars >= GATE_INSERTED_CHARS || untypedChars >= GATE_UNTYPED_CHARS) {
      aiFields.push({ qid, insertedChars, untypedChars: Math.max(0, untypedChars) });
      reasons.push(
        insertedChars >= GATE_INSERTED_CHARS
          ? `${qid}: ${insertedChars} characters pasted or dropped in`
          : `${qid}: ${untypedChars} more characters than were typed`
      );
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

  const aiUse = aiFields.length > 0;
  return { pass: !aiUse && !lowEffort, aiUse, lowEffort, reasons, minutes, writtenAvgChars, aiFields };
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

/** The server's stop record: true / false, or null if it couldn't be checked. */
async function serverStop(subject: string): Promise<boolean | null> {
  try {
    const res = await fetch(`/api/pretest-gate?subject=${encodeURIComponent(subject)}`, { cache: "no-store" });
    if (!res.ok) return null;
    const { stopped } = (await res.json()) as { stopped?: boolean };
    return stopped === true;
  } catch {
    return null;
  }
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
  if (subject === UNKNOWN_SUBJECT_ID || isGenerated(subject)) return false;
  try {
    if (sessionStorage.getItem(checkedKey(subject)) === "clear") return false;
  } catch {
    /* no storage: ask the server */
  }
  const stopped = await serverStop(subject);
  if (stopped) {
    recordPretestStop();
    return true;
  }
  if (stopped === false) {
    try {
      sessionStorage.setItem(checkedKey(subject), "clear");
    } catch {
      /* ignore */
    }
  }
  return false;
}
