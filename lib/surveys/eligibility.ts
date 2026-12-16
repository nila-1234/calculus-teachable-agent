import { UNTYPED_TOLERANCE_CHARS } from "@/lib/page-clipboard";
import {
  parseMulti,
  parseTyping,
  TYPING_SUFFIX,
  type SurveyAnswers,
} from "./types";

/**
 * Screening rules: who is filtered out before the study begins.
 *
 * The study targets participants who have met calculus but are not specialists,
 * so both over- and under-qualified people are excluded:
 *
 *  - Ceiling (self-report): highest level of mathematics, number of calculus
 *    courses, and number of college mathematics courses of any kind.
 *  - Currently enrolled in a calculus course — excluded so the study material
 *    is not concurrent coursework.
 *  - Floor (skill checks): two multiple-choice questions that must be answered
 *    correctly. Demonstrated ability is a stronger floor than any self-report,
 *    which is why the earlier self-report floor items ("which topics", "when
 *    last studied") were dropped. The items are adapted from the parallel
 *    product-rule study (Eason Chen), which found typed skill checks
 *    over-rejected on surface form and switched to multiple choice.
 *
 * Option ids are the option labels themselves, and lib/surveys/definitions.ts
 * builds the same items — the two must stay in step. The skill-check option
 * lists live here and are imported by definitions, so a correct answer can
 * never drift out of the presented option set.
 */

/** Option lists for the two skill-check items, shared with definitions.ts. */
export const ALGEBRA_CHECK_OPTIONS = [
  "\\(800 + 40m\\)",
  "\\(800 - 40m\\)",
  "\\(2400 - 40m\\)",
  "\\(40m - 800\\)",
];
export const POWER_RULE_OPTIONS = [
  "\\(5x^4 + 7\\)",
  "\\(x^4\\)",
  "\\(5x^4\\)",
  "\\(5x^5 + 7x\\)",
];

/**
 * The correct answer for each skill check, taken by index from the option
 * lists above so it is always exactly one of the presented options. A
 * participant is eligible only if they choose these — any other answer, or
 * none, is disqualifying.
 */
export const SKILL_CHECK_ANSWERS: Record<string, string> = {
  algebra_check: ALGEBRA_CHECK_OPTIONS[1],
  power_rule_check: POWER_RULE_OPTIONS[2],
};

/**
 * Choosing any of these answers makes a participant ineligible. Keys are item
 * ids; values are option ids, which are the option labels themselves.
 */
/**
 * The written screening answer used as an AI-use check: screening Q5, the Q1a
 * of the participant's pre-test version (show your work). Someone who pastes a
 * written answer in — typically from an AI tool — is screened out.
 */
export const AI_CHECK_ITEM = "q1a";

/**
 * The old AI-use threshold (until 2026-12-04): 20+ pasted, dropped or untyped
 * characters. Now used only for typing records saved before the change, which
 * have no outside-the-page paste count. The current rule (lib/page-clipboard):
 * a paste or drop of more than 3 characters from outside the page, or more
 * than 3 untyped characters.
 */
export const LEGACY_PASTE_CHARS = 20;

/**
 * The ceiling: self-reports that suggest someone may already know the
 * material (Calculus II or beyond, or 3+ calculus courses).
 *
 * Self-report alone no longer screens anyone out. Pilot screening turned away
 * 40% of people on the ceiling alone, many of whom would still learn from the
 * study. Instead, someone over the ceiling has their worked problem (Q5) graded,
 * and is screened out only if it is already fully correct — they demonstrably
 * know the material (see applyCeilingCheck).
 */
export const CEILING_OPTIONS: Record<string, string[]> = {
  "highest-math": ["Calculus II", "Calculus III or higher"],
  "calculus-courses": ["3 or more"],
};

/** @deprecated The ceiling no longer rejects on its own; see CEILING_OPTIONS. */
export const INELIGIBLE_OPTIONS = CEILING_OPTIONS;

/** Failed-item id recorded when someone over the ceiling already solves Q5. */
export const CEILING_Q5_CORRECT = "ceiling-q5-correct";

/**
 * Formatting a participant does not type by hand but AI tools produce: LaTeX
 * commands and delimiters, markdown emphasis / headings, and chatbot phrasing.
 * Returns the markers found (empty if none). "$…$" counts only when it does
 * not open with a digit, so prices ("$45 and $900") are not a marker.
 */
const AI_WORDING: [string, RegExp][] = [
  ["LaTeX", /\\(frac|cdot|times|text|sqrt|left|right|quad|boxed|implies|Rightarrow|le|ge)\b|\\\(|\\\)|\\\[|\\\]|\$\$|\$(?!\d)[^$\n]+\$/],
  ["markdown bold", /\*\*[^*\n]+\*\*/],
  ["markdown heading", /^\s{0,3}#{1,4}\s+\S/m],
  ["chatbot phrasing", /\b(as an ai|i hope this helps|certainly!|here'?s (a|the) step-by-step)\b/i],
];

export function aiWordingMarkers(text: string): string[] {
  return AI_WORDING.filter(([, re]) => re.test(text)).map(([name]) => name);
}

export type EligibilityResult = {
  eligible: boolean;
  /**
   * The ceiling self-reports this person chose (empty if none). When non-empty
   * and nothing else failed, eligibility still depends on the Q5 grade: call
   * applyCeilingCheck before treating the result as final.
   */
  ceilingHits: string[];
  /** True when the result is not final until the Q5 ceiling check has run. */
  needsCeilingCheck: boolean;
  /** Item ids that triggered exclusion, for the record. */
  failedItems: string[];
  /** The disqualifying options chosen, or a skill-check failure note. */
  reasons: string[];
};

/**
 * A participant fails if they pick a disqualifying option on any self-report
 * item, or if they get either skill check wrong.
 *
 * The skill checks are defined by their one correct answer, so a wrong or blank
 * response fails — the opposite of the self-report items, where only the listed
 * options fail. The items are required, so a blank is defensive only.
 */
export function evaluateEligibility(answers: SurveyAnswers): EligibilityResult {
  const failedItems: string[] = [];
  const reasons: string[] = [];

  // The ceiling is recorded, not failed: see CEILING_OPTIONS.
  const ceilingHits: string[] = [];
  for (const [itemId, over] of Object.entries(CEILING_OPTIONS)) {
    const raw = answers[itemId] ?? "";
    const chosen = raw.includes("|") ? parseMulti(raw) : raw ? [raw] : [];
    ceilingHits.push(...chosen.filter((choice) => over.includes(choice)));
  }

  for (const [itemId, correct] of Object.entries(SKILL_CHECK_ANSWERS)) {
    const raw = (answers[itemId] ?? "").trim();
    if (raw !== correct) {
      failedItems.push(itemId);
      reasons.push(`${itemId}: ${raw ? "incorrect" : "unanswered"}`);
    }
  }

  // AI-use check on screening Q5, from the typing log and the wording.
  if (answers[AI_CHECK_ITEM] !== undefined) {
    const text = answers[AI_CHECK_ITEM] ?? "";

    // No attempt at all: nothing but spaces or symbols (e.g. "()" from the
    // keypad, "-", "?"). Counts as blank, which screens out.
    // Keypad words (sqrt, pi) don't count as an attempt on their own.
    const blank = !/[\p{L}\p{N}]/u.test(text.replace(/sqrt|pi/gi, ""));
    if (blank) {
      failedItems.push(AI_CHECK_ITEM);
      reasons.push(`${AI_CHECK_ITEM}: left blank (no attempt: "${text.trim().slice(0, 20)}")`);
    }

    const typing = parseTyping(answers[`${AI_CHECK_ITEM}${TYPING_SUFFIX}`]);
    const aiReasons: string[] = [];

    // 1. Pasted or dropped in from outside the page (more than 3 characters,
    //    even if deleted afterwards). Pasting from the page itself — the
    //    problem statement, their own text — is fine.
    const inserted = typing.pastedChars + typing.droppedChars;
    const legacy = typing.outsidePasteCount === undefined;
    const outside = legacy ? inserted >= LEGACY_PASTE_CHARS : typing.outsidePasteCount! > 0;
    if (outside) {
      aiReasons.push(
        legacy
          ? `${inserted} characters pasted in`
          : `${typing.outsidePastedChars ?? 0} characters pasted from outside the page`
      );
    }

    // 2. Text that arrived without being typed, pasted or entered on the keypad
    //    (autofill, an extension, a script). Only judged when typing was logged.
    const accounted =
      Math.max(typing.keystrokes, typing.typedChars ?? 0) +
      (typing.keypadChars ?? 0) +
      typing.pastedChars +
      typing.droppedChars;
    const unexplained = text.trim().length - accounted;
    const untypedLimit = legacy ? LEGACY_PASTE_CHARS - 1 : UNTYPED_TOLERANCE_CHARS;
    if (typing.firstFocusAt != null && !outside && unexplained > untypedLimit) {
      aiReasons.push(`${unexplained} more characters than were typed`);
    }

    // 3. Wording only an AI tool or a copy would produce: the page shows pasted
    //    text as plain text and the keypad inserts plain symbols, so a typed
    //    answer has no LaTeX or markdown in it.
    const markers = aiWordingMarkers(text);
    if (markers.length) aiReasons.push(`AI-style formatting (${markers.join(", ")})`);

    if (aiReasons.length && !blank) {
      failedItems.push(AI_CHECK_ITEM);
      reasons.push(`${AI_CHECK_ITEM}: ${aiReasons.join("; ")} (possible AI use)`);
    }
  }

  const eligible = failedItems.length === 0;
  return {
    eligible,
    failedItems,
    reasons,
    ceilingHits,
    // Someone screened out for another reason needs no grading.
    needsCeilingCheck: eligible && ceilingHits.length > 0,
  };
}

/** The Q5 ceiling check's result, from /api/screening-ceiling-check. */
export type CeilingCheck =
  | { status: "graded"; points: number; maxPoints: number }
  | { status: "error"; error: string };

/**
 * Finishes eligibility for someone over the ceiling: screened out only when
 * their Q5 worked problem is already fully correct (every rubric point met).
 * If grading failed, they are admitted — a grader outage must not cost a
 * participant — and the record shows the check did not complete.
 */
export function applyCeilingCheck(
  result: EligibilityResult,
  check: CeilingCheck
): EligibilityResult {
  if (!result.needsCeilingCheck) return result;
  const final = { ...result, needsCeilingCheck: false };
  if (check.status === "graded" && check.maxPoints > 0 && check.points >= check.maxPoints) {
    return {
      ...final,
      eligible: false,
      failedItems: [...result.failedItems, CEILING_Q5_CORRECT],
      reasons: [
        ...result.reasons,
        `${CEILING_Q5_CORRECT}: self-reported ${result.ceilingHits.join(" / ")}, and Q5 already fully correct (${check.points}/${check.maxPoints})`,
      ],
    };
  }
  return final;
}


/**
 * Remembering the outcome so a screened-out participant cannot simply answer
 * again with different answers.
 *
 * localStorage rather than sessionStorage: sessionStorage is cleared when the
 * tab closes, which is exactly the "come back and retry" case this blocks.
 *
 * LIMITATION: this is browser-scoped, so a different browser, a private window,
 * or cleared site data defeats it. Enforcing it properly needs a server-side
 * record keyed on a participant identifier that exists *before* screening —
 * the Prolific ID from the launch URL is the natural one, since the subject ID
 * is not collected until the pre-survey. Every screening attempt is logged with
 * its answers and outcome, so retries are at least detectable after the fact.
 */
const SCREENING_OUTCOME_KEY = "screening:outcome";

export type ScreeningOutcome = "eligible" | "ineligible";

export function recordScreeningOutcome(eligible: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      SCREENING_OUTCOME_KEY,
      eligible ? "eligible" : "ineligible"
    );
  } catch {
    /* ignore unavailable storage */
  }
}

export function getScreeningOutcome(): ScreeningOutcome | null {
  if (typeof window === "undefined") return null;
  try {
    const value = localStorage.getItem(SCREENING_OUTCOME_KEY);
    return value === "eligible" || value === "ineligible" ? value : null;
  } catch {
    return null;
  }
}

export function isScreenedOut(): boolean {
  return getScreeningOutcome() === "ineligible";
}

/** For resetting between participants on a shared machine. */
export function clearScreeningOutcome(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(SCREENING_OUTCOME_KEY);
  } catch {
    /* ignore unavailable storage */
  }
}
