import { UNTYPED_TOLERANCE_CHARS } from "@/lib/page-clipboard";
import { aiWordingMarkers } from "@/lib/surveys/eligibility";
import type { LogDoc } from "./report";

/**
 * AI-use check, following the Oak Lab keystroke-tracker method
 * (github.com/the-oak-lab/keystroke-tracker, flagging_cheaters.R):
 *
 *  1. Logging — every text answer's keystroke_log (components/keystroke-tracker).
 *  2. Flagging — an answer is flagged if there was MORE THAN ONE paste event,
 *     or the final answer has MORE CHARACTERS THAN KEYS PRESSED (beyond a
 *     one-character tolerance, TYPING_TOLERANCE — the tracker can miss the
 *     last key of a box that is sent or left quickly). Characters
 *     entered with the on-screen math keypad count as typed here, since the
 *     keypad has no keystrokes and would otherwise flag every keypad user.
 *     Logs recorded from 2026-12-04 on carry an outside-the-page paste count
 *     (lib/page-clipboard) and are flagged by the pre-test gate's rule instead:
 *     a paste or drop of more than 3 characters from outside the page, or more
 *     than 3 characters that weren't typed (incl. phone keyboards and
 *     autocorrect), keypad-entered, pasted or dropped. Pasting from the page
 *     itself is not a flag.
 *     Any answer is also flagged for AI-style wording (LaTeX, markdown,
 *     chatbot phrasing: the screener's detector, lib/surveys/eligibility),
 *     read from the answer's text, so older logs are covered too. Past the
 *     pre-test this only marks the answer; nobody is stopped for it.
 *  3. Manual review — flagged answers are listed (and exported as
 *     possible_cheaters.csv) with per-person counts n_with_pastes and
 *     n_too_short. A flag is a prompt to look, not a verdict.
 */

export type KeystrokeAnswer = {
  subjectId: string;
  qid: string;
  step: string;
  keypresses: number;
  keypadChars: number;
  pastes: number;
  copies: number;
  pastedChars: number;
  /** Outside-the-page pastes and their length; null on logs from before 2026-12-04. */
  outsidePastes: number | null;
  outsidePastedChars: number;
  /** Characters not typed, keypad-entered, pasted or dropped (new logs only, else 0). */
  untypedChars: number;
  chars: number;
  text: string;
  at: string;
  /** New logs: an outside-the-page paste. Older logs: more than one paste. */
  flagPaste: boolean;
  flagTooShort: boolean;
  /** AI-style wording found in the text (empty if none). */
  wording: string[];
  flagWording: boolean;
};

export type KeystrokePerson = {
  subjectId: string;
  answers: number;
  nWithPastes: number;
  nTooShort: number;
  nWithWording: number;
  /** Any paste at all, even a single one (not a flag on its own). */
  anyPaste: number;
  flagged: boolean;
};

export type AiCheck = {
  people: KeystrokePerson[];
  /** Flagged answers, for manual review. */
  flagged: KeystrokeAnswer[];
  /** How many answers had a keystroke log at all (0 for older runs). */
  logged: number;
};

const MAX_TEXT = 1500;

/**
 * Characters an answer may have beyond the keys logged before it counts as
 * "more characters than keys pressed". Logs from before 2026-12-04 counted key
 * releases, so a key still held when the box was sent or left was missed; the
 * tracker now counts key presses, but older logs still need the tolerance.
 */
export const TYPING_TOLERANCE = 1;

/**
 * Keystroke logs from the consent form. The tracker no longer records that page
 * (it asks for the participant's name), but runs from before the fix did, so
 * the analysis ignores any that are still stored.
 */
export function isConsentLog(d: LogDoc): boolean {
  const path = String(d.data?.path ?? "");
  const qid = String(d.data?.qid ?? "");
  return d.scenario_id === "consent" || path.startsWith("/consent") || qid.startsWith("/consent");
}

/**
 * Every logged answer with its keystroke counts and flags (latest log per
 * participant and answer). buildAiCheck keeps only the flagged ones; the
 * answers export needs them all.
 */
export function keystrokeAnswers(docs: LogDoc[]): KeystrokeAnswer[] {
  // Latest log per participant and answer (a log is re-sent as typing goes on).
  const latest = new Map<string, LogDoc>();
  for (const d of docs) {
    if (d.event !== "keystroke_log" || !d.subject_id) continue;
    const qid = String(d.data?.qid ?? "");
    if (!qid) continue;
    const key = `${d.subject_id}::${qid}`;
    const prev = latest.get(key);
    if (!prev || (d.timestamp ?? "") >= (prev.timestamp ?? "")) latest.set(key, d);
  }

  // A box left empty (e.g. a chat box after its message was sent) is not an answer.
  const nonEmpty = [...latest.values()].filter((d) => String(d.data?.text ?? "").trim());

  const answers: KeystrokeAnswer[] = nonEmpty.filter((d) => !isConsentLog(d)).map((d) => {
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const text = String(d.data?.text ?? "");
    const wording = aiWordingMarkers(text);
    const keypresses = n(d.data?.keypresses);
    const keypadChars = n(d.data?.keypad_chars);
    const pastes = n(d.data?.pastes);
    const pastedChars = n(d.data?.pasted_chars) + n(d.data?.dropped_chars);
    const newRule = typeof d.data?.outside_pastes === "number";
    const outsidePastes = newRule ? n(d.data?.outside_pastes) : null;
    const typed = Math.max(keypresses, n(d.data?.typed_chars));
    const untypedChars = newRule ? Math.max(0, text.length - (typed + keypadChars + pastedChars)) : 0;
    return {
      subjectId: d.subject_id!,
      qid: String(d.data?.qid),
      step: d.scenario_id ?? "",
      keypresses,
      keypadChars,
      pastes,
      copies: n(d.data?.copies),
      pastedChars,
      outsidePastes,
      outsidePastedChars: n(d.data?.outside_pasted_chars),
      untypedChars,
      chars: text.length,
      text: text.slice(0, MAX_TEXT),
      at: d.timestamp ?? "",
      flagPaste: newRule ? outsidePastes! > 0 : pastes > 1,
      // Older logs: one extra character is tolerated (see TYPING_TOLERANCE):
      // they counted key releases and could miss the last key.
      flagTooShort: newRule
        ? untypedChars > UNTYPED_TOLERANCE_CHARS
        : text.length > keypresses + keypadChars + TYPING_TOLERANCE,
      wording,
      flagWording: wording.length > 0,
    };
  });

  return answers;
}

export function buildAiCheck(docs: LogDoc[]): AiCheck {
  const answers = keystrokeAnswers(docs);
  const bySubject = new Map<string, KeystrokeAnswer[]>();
  for (const a of answers) {
    bySubject.set(a.subjectId, [...(bySubject.get(a.subjectId) ?? []), a]);
  }

  const people: KeystrokePerson[] = [...bySubject.entries()]
    .map(([subjectId, list]) => {
      const nWithPastes = list.filter((a) => a.flagPaste).length;
      const nTooShort = list.filter((a) => a.flagTooShort).length;
      const nWithWording = list.filter((a) => a.flagWording).length;
      return {
        subjectId,
        answers: list.length,
        nWithPastes,
        nTooShort,
        nWithWording,
        anyPaste: list.filter((a) => a.pastes > 0).length,
        flagged: nWithPastes + nTooShort + nWithWording > 0,
      };
    })
    .sort(
      (a, b) =>
        Number(b.flagged) - Number(a.flagged) ||
        b.nWithPastes + b.nTooShort + b.nWithWording - (a.nWithPastes + a.nTooShort + a.nWithWording) ||
        a.subjectId.localeCompare(b.subjectId)
    );

  return {
    people,
    flagged: answers
      .filter((a) => a.flagPaste || a.flagTooShort || a.flagWording)
      .sort((a, b) => a.subjectId.localeCompare(b.subjectId) || a.at.localeCompare(b.at)),
    logged: answers.length,
  };
}

/** Which study section a keystroke answer's step belongs to. */
export function sectionOf(step: string): "pretest" | "posttest" | "post" | "instruction" | "other" {
  if (step === "pretest" || step === "posttest" || step === "post") return step;
  if (/^\d+$/.test(step) || step.startsWith("lesson-") || step === "instruction") return "instruction";
  return "other";
}

/**
 * The dashboard's AI-use flag (decided 2026-12-06, "AI-use flags" section):
 * an answer logged from 2026-12-04 on is flagged only for a paste from outside
 * the page (pasting the problem statement or one's own work is allowed);
 * older answers keep the earlier rule (more than one paste, or more characters
 * than keys pressed).
 */
export function isAiFlag(a: KeystrokeAnswer): boolean {
  return (a.outsidePastes != null ? a.flagPaste : a.flagPaste || a.flagTooShort) || a.flagWording;
}

/**
 * The answers the "AI-use flags" section lists: instruction answers of
 * completers who weren't stopped, flagged by isAiFlag. `excludedIds` are left
 * out unless shown on purpose.
 */
export function instructionFlags(
  answers: KeystrokeAnswer[],
  { completers, stopped, excludedIds }: { completers: Set<string>; stopped: Set<string>; excludedIds: Set<string> }
): KeystrokeAnswer[] {
  return answers.filter(
    (a) =>
      completers.has(a.subjectId) &&
      !stopped.has(a.subjectId) &&
      !excludedIds.has(a.subjectId) &&
      sectionOf(a.step) === "instruction" &&
      isAiFlag(a)
  );
}
