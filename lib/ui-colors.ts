/**
 * One colour language for every participant page (team decision, 2026-12-08):
 *
 *  - blue   a choice that is selected but not judged yet, and the step in focus
 *  - green  positive / correct: Pass, Include, a right answer (check mark)
 *  - red    negative / wrong:   Fail, Exclude, a wrong answer (x mark)
 *
 * Pass/Include and Fail/Exclude buttons are outlined in their colour before
 * they are chosen and filled once chosen, so the colour never changes meaning.
 */
export const SELECTED_ROW = "border-blue-600 bg-blue-50";
export const SELECTED_SOLID = "border-blue-600 bg-blue-600 text-white";
export const FOCUS_STEP = "border-blue-400 bg-blue-50/40";

const DECISION_BASE =
  "border-2 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";

/** Pass / Include. */
export function positiveButton(chosen: boolean): string {
  return `${DECISION_BASE} border-green-600 ${
    chosen ? "bg-green-600 text-white" : "bg-white text-green-700 enabled:hover:bg-green-600 enabled:hover:text-white"
  }`;
}

/** Fail / Exclude. */
export function negativeButton(chosen: boolean): string {
  return `${DECISION_BASE} border-red-600 ${
    chosen ? "bg-red-600 text-white" : "bg-white text-red-700 enabled:hover:bg-red-600 enabled:hover:text-white"
  }`;
}

/** Every tag / status pill: one neutral style, whatever it labels. */
export const TAG = "bg-stone-100 text-stone-600";

/** The participant's own chat bubble: grey, so green keeps meaning "correct". */
export const OWN_BUBBLE = "bg-stone-200 text-stone-800";
